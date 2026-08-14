#!/usr/bin/env python3
"""Contract checks for the skeleton itself.

Nothing here hardcodes a service or a port: the expectations are read from
.docker/services.json and the preset manifests, so a stack added under
.presets/ is checked on the same terms as the ones that shipped.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

from skeleton_presets import (
    PresetError,
    ROLE_SERVICES,
    assert_stack_contract,
    available_presets,
    load_manifest,
    load_registry,
    registry_env_keys,
    resolve_ports,
    resolve_profiles,
)

ROOT = Path(__file__).resolve().parents[1]

# Keys the skeleton owns regardless of which preset is active.
BASE_ENV = {
    "APP_PRESET",
    "APP_DOCKERFILE",
    "ASSETS_DOCKERFILE",
    "PORT_HTTP",
    "PROJECT_NAME",
}


def fail(message: str) -> None:
    print(f"smoke: {message}", file=sys.stderr)
    raise SystemExit(1)


def read_json(path: Path) -> dict[str, object]:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        fail(f"{path.relative_to(ROOT)} contains invalid JSON: {error.msg}")
    if not isinstance(value, dict):
        fail(f"{path.relative_to(ROOT)} must contain a JSON object")
    return value


def parse_env_example(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if "=" not in line:
            fail(f"{path.relative_to(ROOT)} contains an invalid env line: {raw_line}")
        name, value = line.split("=", 1)
        values[name] = value
    return values


def assert_presets_are_well_formed() -> dict[str, dict]:
    """Every preset must declare a runtime and ship its own .stack/ contract."""
    manifests: dict[str, dict] = {}
    for preset in available_presets(ROOT / ".presets"):
        try:
            manifest = load_manifest(preset, ROOT)
            assert_stack_contract(preset, manifest, ROOT)
        except PresetError as error:
            fail(str(error))
        manifests[preset] = manifest
    if not manifests:
        fail(".presets/ contains no presets")
    return manifests


def assert_devctl_profile(registry: dict, manifests: dict[str, dict]) -> None:
    profile = read_json(ROOT / ".devctl.json")
    expected = {
        "adapter": "docker-compose",
        "compose_file": ".docker/compose.yml",
        "env_file": ".env",
        "http_port_env": "PORT_HTTP",
        "health_check_path": "/health",
        "health_check_statuses": [204],
        "primary_service": "gateway",
    }
    for key, value in expected.items():
        if profile.get(key) != value:
            fail(f".devctl.json field {key!r} must be {value!r}")

    extra_ports = profile.get("extra_port_envs")
    if not isinstance(extra_ports, list):
        fail(".devctl.json extra_port_envs must be a list")

    known_ports = set()
    for service in registry.values():
        known_ports |= set(service.get("ports", {}))
    unknown = [p for p in extra_ports if p not in known_ports]
    if unknown:
        fail(f".devctl.json manages ports no service registers: {unknown}")

    active = read_active_preset()
    if active and active in manifests:
        wanted = list(resolve_ports(manifests[active], registry))
        if extra_ports != wanted:
            fail(
                f".devctl.json extra_port_envs {extra_ports} do not match the "
                f"{active!r} preset's services (expected {wanted}); re-run "
                "`devctl make skeleton.preset use=<name>`"
            )

    managed_ports = [profile["http_port_env"], *extra_ports]
    if len(managed_ports) != len(set(managed_ports)):
        fail(".devctl.json manages the same port variable twice")

    preferred = profile.get("preferred_ports")
    if not isinstance(preferred, list) or len(preferred) != len(managed_ports):
        fail(".devctl.json preferred_ports must have one entry per managed port")


def read_active_preset() -> str | None:
    path = ROOT / ".versions" / "current.json"
    if not path.is_file():
        return None
    preset = json.loads(path.read_text(encoding="utf-8")).get("preset")
    return preset if preset and preset != "none" else None


def assert_env_example(registry: dict, manifests: dict[str, dict]) -> None:
    """.env.example documents every key any preset could need.

    The skeleton keeps the union rather than a per-preset subset: a preset
    switch must not require hand-editing .env before the stack will boot.
    """
    env_path = ROOT / ".env.example"
    values = parse_env_example(env_path)

    required = set(BASE_ENV) | registry_env_keys(registry)
    for manifest in manifests.values():
        required |= set(manifest.get("env", []))

    missing = sorted(required - set(values))
    if missing:
        fail(f".env.example is missing required keys: {missing}")

    for key, value in values.items():
        if key.startswith("PORT_") and not value.isdigit():
            fail(f".env.example {key} must be a port number, got {value!r}")


def assert_compose_matches_registry(registry: dict) -> None:
    compose = read_compose()
    services = compose.get("services", {})

    for role in ROLE_SERVICES:
        if role not in services:
            fail(f".docker/compose.yml must define the {role!r} service")

    for name, spec in registry.items():
        profile = spec["profile"]
        for service in spec.get("compose_services", []):
            if service not in services:
                fail(f".docker/compose.yml has no {service!r} service for registry entry {name!r}")
            profiles = services[service].get("profiles", [])
            if profiles != [profile]:
                fail(
                    f".docker/compose.yml service {service!r} must sit behind "
                    f"profile [{profile!r}], got {profiles}"
                )


def read_compose() -> dict:
    """Service names and their profiles, without a YAML dependency.

    smoke runs inside the `tools` container, which has no Docker socket, so
    this cannot shell out to `docker compose config`. CI validates the full
    file separately; what these checks need is only the service/profile map.
    """
    services: dict[str, dict] = {}
    current: str | None = None
    for line in (ROOT / ".docker/compose.yml").read_text(encoding="utf-8").splitlines():
        service = re.match(r"^  ([a-z0-9-]+):\s*$", line)
        if service:
            current = service.group(1)
            services[current] = {}
            continue
        profiles = re.match(r"^    profiles:\s*\[(.*)\]\s*$", line)
        if profiles and current:
            services[current]["profiles"] = [
                p.strip().strip('"\'') for p in profiles.group(1).split(",") if p.strip()
            ]
    return {"services": services}


def assert_compose_uses_loopback_ports(registry: dict) -> None:
    compose = (ROOT / ".docker/compose.yml").read_text(encoding="utf-8")
    ports = ["PORT_HTTP"]
    for service in registry.values():
        ports.extend(service.get("ports", {}))
    for port_name in ports:
        pattern = rf"127\.0\.0\.1:\$\{{{re.escape(port_name)}\}}:"
        if not re.search(pattern, compose):
            fail(f".docker/compose.yml must publish {port_name} on 127.0.0.1")


def assert_compose_profiles_matches_preset(registry: dict, manifests: dict[str, dict]) -> None:
    """COMPOSE_PROFILES must be exactly what the active preset's manifest implies.

    This is the check that catches a hand-edited .env: a stack whose datastore
    profiles have drifted boots without the services it declared.
    """
    values = parse_env_example(ROOT / ".env.example")
    preset = values.get("APP_PRESET", "none")
    if preset == "none":
        return
    if preset not in manifests:
        fail(f".env.example APP_PRESET={preset!r} has no manifest under .presets/")
    wanted = ",".join(resolve_profiles(manifests[preset], registry))
    if values.get("COMPOSE_PROFILES") != wanted:
        fail(
            f".env.example COMPOSE_PROFILES must be {wanted!r} for preset "
            f"{preset!r}, got {values.get('COMPOSE_PROFILES')!r}; "
            "run `devctl make skeleton.preset use=<preset>` to resync"
        )


def assert_project_name_contract() -> None:
    profile = read_json(ROOT / ".devctl.json")
    env = profile.get("env")
    project_name = env.get("PROJECT_NAME") if isinstance(env, dict) else None
    if not isinstance(project_name, str) or not re.fullmatch(r"devctl_[a-z0-9_]+", project_name):
        fail(".devctl.json env.PROJECT_NAME must match devctl_<lowercase_name>")
    if profile.get("compose_project_name") != project_name:
        fail(".devctl.json compose_project_name must match env.PROJECT_NAME")
    example_name = parse_env_example(ROOT / ".env.example").get("PROJECT_NAME")
    if example_name != project_name:
        fail(
            ".env.example PROJECT_NAME must match .devctl.json env.PROJECT_NAME "
            f"({example_name!r} != {project_name!r})"
        )


def assert_no_legacy_old_name() -> None:
    # Split so this check does not match its own source.
    old_name = "legacy" + "-php-vite"
    ignored_dirs = {".git", "node_modules", "vendor"}
    for path in ROOT.rglob("*"):
        if any(part in ignored_dirs for part in path.parts):
            continue
        relative = path.relative_to(ROOT)
        if old_name in str(relative):
            fail(f"old legacy preset path is still present: {relative}")
        if path.is_file():
            text = path.read_text(encoding="utf-8", errors="ignore")
            if old_name in text:
                fail(f"old legacy preset name is still referenced in {relative}")


def assert_active_makefile_is_valid_if_present() -> None:
    active_mk = ROOT / ".make" / "active.mk"
    if not active_mk.is_file():
        return
    if not shutil.which("make"):
        print(
            "smoke: 'make' not found, skipping .make/active.mk syntax check",
            file=sys.stderr,
        )
        return
    result = subprocess.run(
        ["make", "-n", "-f", str(active_mk)], cwd=ROOT, capture_output=True, text=True
    )
    if result.returncode != 0:
        fail(f".make/active.mk is not valid make syntax:\n{result.stderr}")


def assert_compose_config_valid_without_preset() -> None:
    result = subprocess.run(
        ["docker", "compose", "--env-file", ".env.example", "-f", ".docker/compose.yml", "config"],
        cwd=ROOT, capture_output=True, text=True,
        env={**os.environ, "APP_PRESET": "none", "COMPOSE_PROFILES": ""},
    )
    if result.returncode != 0:
        fail(f"docker compose config failed with APP_PRESET=none:\n{result.stderr}")


def main() -> None:
    registry = load_registry(ROOT)
    manifests = assert_presets_are_well_formed()
    assert_devctl_profile(registry, manifests)
    assert_env_example(registry, manifests)
    assert_compose_profiles_matches_preset(registry, manifests)
    assert_project_name_contract()
    assert_compose_matches_registry(registry)
    assert_compose_uses_loopback_ports(registry)
    assert_no_legacy_old_name()
    assert_active_makefile_is_valid_if_present()
    if shutil.which("docker"):
        assert_compose_config_valid_without_preset()
    print("smoke: ok")


if __name__ == "__main__":
    main()
