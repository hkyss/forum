#!/usr/bin/env python3
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path, PurePosixPath

from preset_markers import prune_text
from skeleton_presets import (
    PresetError,
    assert_stack_contract,
    available_presets,
    load_manifest,
    load_registry,
    resolve_env,
    resolve_ports,
)

ROOT = Path(__file__).resolve().parents[1]

# The manifest layer raises PresetError; callers of this script have always
# caught InstallPresetError, so the two are one type rather than two.
InstallPresetError = PresetError


_DEPENDENCY_DIRS = (
    "vendor",
    "node_modules",
    "frontend/node_modules",
    ".next",
    "dist",
    "build",
)


def apps_is_clean(root: Path) -> bool:
    pathspecs = ["apps", *(f":(exclude)apps/{d}" for d in _DEPENDENCY_DIRS)]
    result = subprocess.run(
        ["git", "status", "--porcelain", "--ignored", "--", *pathspecs],
        cwd=root, capture_output=True, text=True,
    )
    return result.returncode == 0 and not result.stdout.strip()


def wipe_apps(apps_dir: Path) -> None:
    if apps_dir.exists():
        shutil.rmtree(apps_dir)
    apps_dir.mkdir(parents=True)


def copy_preset(preset: str, presets_dir: Path, apps_dir: Path) -> None:
    source = presets_dir / preset
    for item in source.iterdir():
        dest = apps_dir / item.name
        if item.is_dir():
            shutil.copytree(item, dest)
        else:
            shutil.copy2(item, dest)


# --- writing project files -------------------------------------------------

def render_active_makefile(preset: str, tmpl_path: Path) -> str:
    text = tmpl_path.read_text(encoding="utf-8")
    return prune_text(text, preset, str(tmpl_path))


def write_active_makefile(preset: str, tmpl_path: Path, active_mk: Path) -> None:
    active_mk.parent.mkdir(parents=True, exist_ok=True)
    active_mk.write_text(render_active_makefile(preset, tmpl_path), encoding="utf-8")


def _apply_env_updates(path: Path, updates: dict[str, str]) -> None:
    lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
    if lines and not lines[-1].endswith("\n"):
        lines[-1] += "\n"
    found = set()
    out = []
    for line in lines:
        key = next((k for k in updates if line.startswith(f"{k}=")), None)
        if key:
            out.append(f"{key}={updates[key]}\n")
            found.add(key)
        else:
            out.append(line)
    for key, value in updates.items():
        if key not in found:
            out.append(f"{key}={value}\n")
    path.write_text("".join(out), encoding="utf-8")


def apply_env(manifest: dict, registry: dict, env_path: Path, example_path: Path) -> None:
    if not env_path.is_file():
        shutil.copy2(example_path, env_path)
    updates = resolve_env(manifest, registry)
    _apply_env_updates(env_path, updates)
    _apply_env_updates(example_path, updates)


def apply_devctl_ports(manifest: dict, registry: dict, profile_path: Path) -> None:
    """Point .devctl.json at exactly the ports this preset's services publish.

    Ports the user already allocated are kept: devctl hands out real ports per
    project, and rewriting them on a preset switch would move a running site.
    """
    if not profile_path.is_file():
        return
    profile = json.loads(profile_path.read_text(encoding="utf-8"))
    http_env = profile.get("http_port_env", "PORT_HTTP")
    previous = dict(zip(
        [http_env, *profile.get("extra_port_envs", [])],
        profile.get("preferred_ports", []),
    ))
    wanted = resolve_ports(manifest, registry)
    profile["extra_port_envs"] = list(wanted)
    profile["preferred_ports"] = [
        previous.get(http_env, 8080),
        *(previous.get(name, default) for name, default in wanted.items()),
    ]
    profile_path.write_text(json.dumps(profile, indent=2) + "\n", encoding="utf-8")


def write_version_preset(preset: str, version_path: Path) -> None:
    if not version_path.is_file():
        return
    data = json.loads(version_path.read_text(encoding="utf-8"))
    data["preset"] = preset
    version_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def validate_compose(root: Path) -> None:
    result = subprocess.run(
        ["docker", "compose", "--env-file", ".env", "-f", ".docker/compose.yml", "config"],
        cwd=root, capture_output=True, text=True,
    )
    if result.returncode != 0:
        raise InstallPresetError(f"docker compose config failed:\n{result.stderr}")


# --- guards ----------------------------------------------------------------

def installed_preset(root: Path) -> str | None:
    path = root / ".versions" / "current.json"
    if not path.is_file():
        return None
    try:
        preset = json.loads(path.read_text(encoding="utf-8")).get("preset")
    except json.JSONDecodeError:
        return None
    return preset if preset and preset != "none" else None


_DEPENDENCY_PREFIXES = tuple(PurePosixPath(d).parts for d in _DEPENDENCY_DIRS)


def _is_dependency_path(rel: PurePosixPath) -> bool:
    """Match whole path segments, so node_modules_old/ is not read as node_modules/."""
    parts = rel.parts
    return any(parts[:len(prefix)] == prefix for prefix in _DEPENDENCY_PREFIXES)


def _tree_fingerprint(base: Path) -> dict[str, str]:
    if not base.is_dir():
        return {}
    prints: dict[str, str] = {}
    for dirpath, dirnames, filenames in os.walk(base):
        rel_dir = PurePosixPath(Path(dirpath).relative_to(base).as_posix())
        # Prune before descending: apps/node_modules alone can hold six figures
        # of files that cannot change the answer.
        dirnames[:] = [d for d in dirnames if not _is_dependency_path(rel_dir / d)]
        for name in filenames:
            rel = rel_dir / name
            path = Path(dirpath) / name
            if _is_dependency_path(rel) or not path.is_file():
                continue
            prints[str(rel)] = hashlib.sha256(path.read_bytes()).hexdigest()
    return prints


def apps_has_project_code(root: Path) -> bool:
    """True once apps/ diverges from the preset scaffold it was materialized from."""
    preset = installed_preset(root)
    if not preset:
        return False
    source = root / ".presets" / preset
    if not source.is_dir():
        return (root / "apps").is_dir() and any((root / "apps").iterdir())
    return _tree_fingerprint(root / "apps") != _tree_fingerprint(source)


def regenerate_active_makefile(root: Path = ROOT) -> str:
    """Rebuild .make/active.mk for the installed preset without touching apps/."""
    preset = installed_preset(root)
    if not preset:
        raise InstallPresetError(
            ".versions/current.json records no preset; run "
            "`devctl make skeleton.preset use=<name>` first"
        )
    write_active_makefile(
        preset, root / ".presets" / "_infra" / "Makefile.tmpl", root / ".make" / "active.mk"
    )
    return preset


def install(
    preset: str,
    *,
    root: Path = ROOT,
    force: bool = False,
    skip_docker_validate: bool = False,
) -> None:
    presets_dir = root / ".presets"
    if preset not in available_presets(presets_dir):
        available = ", ".join(available_presets(presets_dir))
        raise InstallPresetError(f"unknown preset {preset!r}; available: {available}")
    manifest = load_manifest(preset, root)
    registry = load_registry(root)
    assert_stack_contract(preset, manifest, root)
    if not force and apps_has_project_code(root):
        raise InstallPresetError(
            f"apps/ holds project code, not the {installed_preset(root)!r} scaffold; "
            f"installing {preset!r} would delete it. Re-run with --force if that is "
            "what you want. To only rebuild .make/active.mk, use --makefile-only."
        )
    if not force and not apps_is_clean(root):
        raise InstallPresetError(
            "apps/ has uncommitted changes; commit or stash first (or pass --force)"
        )

    wipe_apps(root / "apps")
    copy_preset(preset, presets_dir, root / "apps")
    write_active_makefile(
        preset, presets_dir / "_infra" / "Makefile.tmpl", root / ".make" / "active.mk"
    )
    apply_env(manifest, registry, root / ".env", root / ".env.example")
    apply_devctl_ports(manifest, registry, root / ".devctl.json")
    write_version_preset(preset, root / ".versions" / "current.json")
    if not skip_docker_validate:
        validate_compose(root)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Materialize a preset into apps/.")
    parser.add_argument("--use", dest="preset")
    parser.add_argument("--force", action="store_true")
    parser.add_argument(
        "--makefile-only",
        action="store_true",
        help="rebuild .make/active.mk for the installed preset, leaving apps/ alone",
    )
    args = parser.parse_args(argv)
    if args.makefile_only == bool(args.preset):
        parser.error("pass exactly one of --use <preset> or --makefile-only")
    try:
        if args.makefile_only:
            preset = regenerate_active_makefile()
            print(f"install-preset: rebuilt .make/active.mk for preset {preset!r}")
            return 0
        install(args.preset, force=args.force)
    except InstallPresetError as error:
        print(f"install-preset: {error}", file=sys.stderr)
        return 1
    print(f"install-preset: apps/ now holds the {args.preset!r} preset")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
