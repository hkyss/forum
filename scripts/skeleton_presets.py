#!/usr/bin/env python3
"""Preset manifests and the infrastructure registry they draw on.

`.docker/services.json` lists the infrastructure a preset may ask for;
`.presets/<name>/preset.json` names the runtime image, the optional extra
roles, and which of those services the stack needs. Everything downstream --
COMPOSE_PROFILES, managed ports, smoke checks -- is derived from these two
files, so adding a stack is adding a folder rather than editing tooling.
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

PLACEHOLDER_DOCKERFILE = ".docker/placeholder/Dockerfile"
ROLE_SERVICES = ("app", "worker", "assets")


class PresetError(RuntimeError):
    pass


def available_presets(presets_dir: Path) -> list[str]:
    return sorted(
        p.name for p in presets_dir.iterdir()
        if p.is_dir() and not p.name.startswith("_")
    )


def _read_json(path: Path, label: str) -> dict:
    if not path.is_file():
        raise PresetError(f"{label} is missing: {path}")
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise PresetError(f"{label} contains invalid JSON: {error.msg}") from error
    if not isinstance(value, dict):
        raise PresetError(f"{label} must contain a JSON object")
    return {k: v for k, v in value.items() if not k.startswith("$")}


def load_registry(root: Path = ROOT) -> dict:
    """The infrastructure a preset may ask for, keyed by service name."""
    return _read_json(root / ".docker" / "services.json", "service registry")


def load_manifest(preset: str, root: Path = ROOT) -> dict:
    manifest = _read_json(
        root / ".presets" / preset / "preset.json", f"preset manifest for {preset!r}"
    )
    registry = load_registry(root)

    if manifest.get("name") != preset:
        raise PresetError(
            f"preset manifest for {preset!r} declares name "
            f"{manifest.get('name')!r}; it must match its directory"
        )
    if not (manifest.get("runtime") or {}).get("dockerfile"):
        raise PresetError(f"preset {preset!r} declares no runtime.dockerfile")

    unknown = [s for s in manifest.get("services", []) if s not in registry]
    if unknown:
        raise PresetError(
            f"preset {preset!r} asks for unknown services {unknown}; "
            f"known: {sorted(registry)}"
        )

    owners: dict[str, str] = {}
    for service in manifest.get("services", []):
        for port in registry[service].get("ports", {}):
            if port in owners:
                raise PresetError(
                    f"preset {preset!r} asks for both {owners[port]!r} and "
                    f"{service!r}, which both manage {port}"
                )
            owners[port] = service
    return manifest


def required_stack_files(manifest: dict) -> list[str]:
    """What a preset must ship in .stack/ for the service graph to work."""
    files = ["nginx.conf", "start-app"]
    if manifest.get("worker"):
        files.append("start-worker")
    if manifest.get("assets"):
        files.append("start-assets")
    return files


def assert_stack_contract(preset: str, manifest: dict, root: Path = ROOT) -> None:
    stack = root / ".presets" / preset / ".stack"
    missing = [name for name in required_stack_files(manifest) if not (stack / name).is_file()]
    if missing:
        raise PresetError(
            f"preset {preset!r} is missing .stack/{{{', '.join(missing)}}}; "
            "every preset owns its nginx config and its start scripts"
        )
    for role in ("runtime", "assets"):
        dockerfile = (manifest.get(role) or {}).get("dockerfile")
        if dockerfile and not (root / dockerfile).is_file():
            raise PresetError(
                f"preset {preset!r} names a {role} dockerfile that does not exist: {dockerfile}"
            )


def resolve_profiles(manifest: dict, registry: dict) -> list[str]:
    """Profiles that must be on for this preset: its roles plus its datastores."""
    profiles = ["app"]
    if manifest.get("assets"):
        profiles.append("assets")
    for service in manifest.get("services", []):
        profiles.append(registry[service]["profile"])
    return profiles


def resolve_ports(manifest: dict, registry: dict) -> dict[str, int]:
    ports: dict[str, int] = {}
    for service in manifest.get("services", []):
        ports.update(registry[service].get("ports", {}))
    return ports


def resolve_env(manifest: dict, registry: dict) -> dict[str, str]:
    """Values that follow from the preset's own choices, not from the user."""
    updates = {
        "APP_PRESET": manifest["name"],
        "COMPOSE_PROFILES": ",".join(resolve_profiles(manifest, registry)),
        "APP_DOCKERFILE": manifest["runtime"]["dockerfile"],
        "ASSETS_DOCKERFILE": (manifest.get("assets") or {}).get(
            "dockerfile", PLACEHOLDER_DOCKERFILE
        ),
    }
    for service in manifest.get("services", []):
        updates.update(registry[service].get("wiring", {}))
    return updates


def registry_env_keys(registry: dict) -> set[str]:
    """Every env key the registry expects .env.example to document."""
    keys: set[str] = set()
    for service in registry.values():
        keys |= set(service.get("wiring", {}))
        keys |= set(service.get("env", []))
        keys |= set(service.get("ports", {}))
    return keys


def collect_presets(root: Path) -> dict:
    presets = available_presets(root / ".presets")

    version_path = root / ".versions" / "current.json"
    active = None
    if version_path.is_file():
        version = json.loads(version_path.read_text(encoding="utf-8"))
        active = version["preset"]

    return {"active": active, "presets": presets}


def format_presets(info: dict) -> str:
    lines = [
        f"{name} (active)" if name == info["active"] else name
        for name in info["presets"]
    ]
    text = "Available presets:\n" + "".join(f"  {line}\n" for line in lines)
    if info["active"] is None:
        text += "Use one with: devctl make skeleton.init name=<name> preset=<preset>\n"
    else:
        text += "Switch with: devctl make skeleton.preset use=<preset>\n"
    return text


def compose_services(preset: str, root: Path = ROOT) -> list[str]:
    """Compose services this preset needs running: the gateway, app, datastores."""
    registry = load_registry(root)
    manifest = load_manifest(preset, root)
    names = ["gateway", "app"]
    if manifest.get("assets"):
        names.append("assets")
    for service in manifest.get("services", []):
        names.extend(registry[service].get("compose_services", []))
    return names


def main() -> None:
    import argparse

    parser = argparse.ArgumentParser(description="Inspect the available presets.")
    parser.add_argument(
        "--compose-services",
        metavar="PRESET",
        help="print the Compose services that preset declares, space separated",
    )
    args = parser.parse_args()
    if args.compose_services:
        print(" ".join(compose_services(args.compose_services, ROOT)))
        return
    print(format_presets(collect_presets(ROOT)), end="")


if __name__ == "__main__":
    main()
