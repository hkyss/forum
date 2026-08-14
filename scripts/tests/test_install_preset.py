#!/usr/bin/env python3
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().parents[1] / "install-preset.py"
sys.path.insert(0, str(MODULE_PATH.parent))
_spec = importlib.util.spec_from_file_location("install_preset", MODULE_PATH)
install_preset = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(install_preset)


def _git(cwd: Path, *args: str) -> None:
    subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True)


REGISTRY = {
    "postgres": {
        "profile": "postgres",
        "compose_services": ["postgres"],
        "ports": {"PORT_DB": 5432},
        "wiring": {"DB_CONNECTION": "pgsql", "DB_HOST": "postgres", "DB_PORT": "5432"},
        "env": ["DB_DATABASE"],
    },
    "mysql": {
        "profile": "mysql",
        "compose_services": ["mysql"],
        "ports": {"PORT_DB": 3306},
        "wiring": {"DB_CONNECTION": "mysql", "DB_HOST": "mysql", "DB_PORT": "3306"},
        "env": ["DB_DATABASE"],
    },
    "redis": {
        "profile": "redis",
        "compose_services": ["redis"],
        "ports": {"PORT_REDIS": 6379},
        "wiring": {"REDIS_HOST": "redis"},
        "env": [],
    },
}


def write_stack(preset_dir: Path, *, worker: bool = True, assets: bool = False) -> None:
    stack = preset_dir / ".stack"
    stack.mkdir(parents=True, exist_ok=True)
    (stack / "nginx.conf").write_text("server { listen 80; }\n", encoding="utf-8")
    (stack / "start-app").write_text("#!/bin/sh\nexec true\n", encoding="utf-8")
    if worker:
        (stack / "start-worker").write_text("#!/bin/sh\nexec true\n", encoding="utf-8")
    if assets:
        (stack / "start-assets").write_text("#!/bin/sh\nexec true\n", encoding="utf-8")


def make_repo(tmp_path: Path) -> Path:
    root = tmp_path / "repo"
    root.mkdir()
    _git(root, "init", "-q")
    _git(root, "config", "user.email", "test@example.com")
    _git(root, "config", "user.name", "test")

    (root / "apps").mkdir()
    (root / "apps/index.html").write_text("placeholder\n", encoding="utf-8")

    for stack in ("php", "node"):
        (root / ".docker" / stack).mkdir(parents=True)
        (root / ".docker" / stack / "Dockerfile").write_text("FROM scratch\n", encoding="utf-8")
    (root / ".docker/services.json").write_text(json.dumps(REGISTRY), encoding="utf-8")

    presets = root / ".presets"
    (presets / "laravel").mkdir(parents=True)
    (presets / "laravel/composer.json").write_text('{"name": "x"}\n', encoding="utf-8")
    (presets / "laravel/public").mkdir()
    (presets / "laravel/public/index.php").write_text("<?php\n", encoding="utf-8")
    (presets / "laravel/preset.json").write_text(json.dumps({
        "name": "laravel",
        "runtime": {"dockerfile": ".docker/php/Dockerfile"},
        "worker": True,
        "services": ["postgres", "redis"],
    }), encoding="utf-8")
    write_stack(presets / "laravel")

    (presets / "next").mkdir(parents=True)
    (presets / "next/package.json").write_text('{"name": "y"}\n', encoding="utf-8")
    (presets / "next/preset.json").write_text(json.dumps({
        "name": "next",
        "runtime": {"dockerfile": ".docker/node/Dockerfile"},
        "worker": False,
        "services": ["mysql"],
    }), encoding="utf-8")
    write_stack(presets / "next", worker=False)

    (presets / "_infra").mkdir(parents=True)
    (presets / "_infra/Makefile.tmpl").write_text(
        "# >>> preset:laravel\nlaravel-only:\n\techo laravel\n# <<< preset\n"
        "# >>> preset:next\nnext-only:\n\techo next\n# <<< preset\n",
        encoding="utf-8",
    )

    (root / ".env.example").write_text("PROJECT_NAME=devctl_x\nAPP_PRESET=none\n", encoding="utf-8")
    (root / ".devctl.json").write_text(json.dumps({
        "http_port_env": "PORT_HTTP",
        "extra_port_envs": [],
        "preferred_ports": [8080],
    }), encoding="utf-8")
    (root / ".versions").mkdir()
    (root / ".versions/current.json").write_text(
        json.dumps({"ref": "v1.0.0", "preset": "none"}), encoding="utf-8"
    )

    _git(root, "add", "-A")
    _git(root, "commit", "-q", "-m", "init")
    return root


class AvailablePresetsTest(unittest.TestCase):
    def test_lists_preset_dirs_excluding_underscore_prefixed(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            self.assertEqual(
                install_preset.available_presets(root / ".presets"),
                ["laravel", "next"],
            )


class InstallTest(unittest.TestCase):
    def test_copies_preset_into_apps_and_writes_env(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            install_preset.install(
                "laravel", root=root, skip_docker_validate=True
            )
            self.assertTrue((root / "apps/composer.json").is_file())
            self.assertTrue((root / "apps/public/index.php").is_file())
            self.assertFalse((root / "apps/index.html").exists())
            env_text = (root / ".env").read_text(encoding="utf-8")
            self.assertIn("APP_PRESET=laravel\n", env_text)
            self.assertIn("COMPOSE_PROFILES=app,postgres,redis\n", env_text)
            version = json.loads((root / ".versions/current.json").read_text())
            self.assertEqual(version["preset"], "laravel")

    def test_renders_active_makefile_scoped_to_chosen_preset(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            install_preset.install("laravel", root=root, skip_docker_validate=True)
            active = (root / ".make/active.mk").read_text(encoding="utf-8")
            self.assertIn("laravel-only:", active)
            self.assertNotIn("next-only:", active)

    def test_switching_preset_is_repeatable(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            install_preset.install("laravel", root=root, skip_docker_validate=True)
            _git(root, "add", "-A")
            _git(root, "commit", "-q", "-m", "install laravel")

            install_preset.install("next", root=root, skip_docker_validate=True)
            self.assertTrue((root / "apps/package.json").is_file())
            self.assertFalse((root / "apps/composer.json").exists())
            active = (root / ".make/active.mk").read_text(encoding="utf-8")
            self.assertIn("next-only:", active)
            self.assertNotIn("laravel-only:", active)
            env_text = (root / ".env").read_text(encoding="utf-8")
            self.assertIn("APP_PRESET=next\n", env_text)
            self.assertIn("COMPOSE_PROFILES=app,mysql\n", env_text)

    def test_unknown_preset_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            with self.assertRaises(install_preset.InstallPresetError):
                install_preset.install("django", root=root, skip_docker_validate=True)

    def test_refuses_dirty_apps_tree_without_force(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            install_preset.install("laravel", root=root, skip_docker_validate=True)
            _git(root, "add", "-A")
            _git(root, "commit", "-q", "-m", "install laravel")
            (root / "apps/local-edit.txt").write_text("uncommitted\n", encoding="utf-8")

            with self.assertRaises(install_preset.InstallPresetError):
                install_preset.install("next", root=root, skip_docker_validate=True)

    def test_force_overrides_dirty_apps_tree(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            install_preset.install("laravel", root=root, skip_docker_validate=True)
            _git(root, "add", "-A")
            _git(root, "commit", "-q", "-m", "install laravel")
            (root / "apps/local-edit.txt").write_text("uncommitted\n", encoding="utf-8")

            install_preset.install("next", root=root, force=True, skip_docker_validate=True)
            self.assertTrue((root / "apps/package.json").is_file())

    def test_refuses_when_apps_has_gitignored_content_without_force(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "repo2"
            root.mkdir()
            _git(root, "init", "-q")
            _git(root, "config", "user.email", "test@example.com")
            _git(root, "config", "user.name", "test")
            (root / ".gitignore").write_text("apps/storage/*\n", encoding="utf-8")
            (root / ".docker/php").mkdir(parents=True)
            (root / ".docker/php/Dockerfile").write_text("FROM scratch\n", encoding="utf-8")
            (root / ".docker/services.json").write_text(json.dumps(REGISTRY), encoding="utf-8")
            presets = root / ".presets"
            (presets / "laravel").mkdir(parents=True)
            (presets / "laravel/composer.json").write_text('{"name": "x"}\n', encoding="utf-8")
            (presets / "laravel/preset.json").write_text(json.dumps({
                "name": "laravel",
                "runtime": {"dockerfile": ".docker/php/Dockerfile"},
                "worker": True,
                "services": ["postgres"],
            }), encoding="utf-8")
            write_stack(presets / "laravel")
            (presets / "_infra").mkdir(parents=True)
            (presets / "_infra/Makefile.tmpl").write_text(
                "# >>> preset:laravel\nlaravel-only:\n\techo laravel\n# <<< preset\n",
                encoding="utf-8",
            )
            (root / "apps").mkdir()
            (root / ".env.example").write_text("PROJECT_NAME=devctl_x\nAPP_PRESET=none\n", encoding="utf-8")
            _git(root, "add", "-A")
            _git(root, "commit", "-q", "-m", "init")

            install_preset.install("laravel", root=root, skip_docker_validate=True)
            _git(root, "add", "-A")
            _git(root, "commit", "-q", "-m", "install laravel")

            (root / "apps/storage").mkdir()
            (root / "apps/storage/dev.log").write_text("local dev data\n", encoding="utf-8")

            with self.assertRaises(install_preset.InstallPresetError):
                install_preset.install("laravel", root=root, skip_docker_validate=True)

    def test_switching_preset_does_not_require_force_when_only_dependency_dirs_exist(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            (root / ".gitignore").write_text("apps/vendor/\napps/node_modules/\n", encoding="utf-8")
            _git(root, "add", "-A")
            _git(root, "commit", "-q", "-m", "add gitignore")

            install_preset.install("laravel", root=root, skip_docker_validate=True)
            _git(root, "add", "-A")
            _git(root, "commit", "-q", "-m", "install laravel")

            (root / "apps/vendor").mkdir()
            (root / "apps/vendor/autoload.php").write_text("<?php\n", encoding="utf-8")

            install_preset.install("next", root=root, skip_docker_validate=True)
            self.assertTrue((root / "apps/package.json").is_file())

    def test_env_example_is_kept_in_sync_with_active_preset(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            install_preset.install("laravel", root=root, skip_docker_validate=True)
            example_text = (root / ".env.example").read_text(encoding="utf-8")
            self.assertIn("APP_PRESET=laravel\n", example_text)
            self.assertIn("COMPOSE_PROFILES=app,postgres,redis\n", example_text)


class ApplyEnvTest(unittest.TestCase):
    MANIFEST = {
        "name": "laravel",
        "runtime": {"dockerfile": ".docker/php/Dockerfile"},
        "worker": True,
        "services": ["postgres"],
    }

    def test_handles_env_file_missing_trailing_newline(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            env_path = root / ".env"
            example_path = root / ".env.example"
            env_path.write_text("PROJECT_NAME=devctl_x", encoding="utf-8")
            example_path.write_text("PROJECT_NAME=devctl_x\nAPP_PRESET=none\n", encoding="utf-8")

            install_preset.apply_env(self.MANIFEST, REGISTRY, env_path, example_path)

            text = env_path.read_text(encoding="utf-8")
            self.assertIn("PROJECT_NAME=devctl_x\n", text)
            self.assertIn("APP_PRESET=laravel\n", text)
            self.assertIn("COMPOSE_PROFILES=app,postgres\n", text)
            self.assertNotIn("devctl_xAPP_PRESET", text)

    def test_writes_the_dockerfiles_and_datastore_wiring(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            env_path = root / ".env"
            example_path = root / ".env.example"
            example_path.write_text("APP_PRESET=none\n", encoding="utf-8")

            install_preset.apply_env(self.MANIFEST, REGISTRY, env_path, example_path)

            text = env_path.read_text(encoding="utf-8")
            self.assertIn("APP_DOCKERFILE=.docker/php/Dockerfile\n", text)
            self.assertIn("ASSETS_DOCKERFILE=.docker/placeholder/Dockerfile\n", text)
            self.assertIn("DB_CONNECTION=pgsql\n", text)
            self.assertIn("DB_HOST=postgres\n", text)


class DevctlPortsTest(unittest.TestCase):
    def test_ports_follow_the_active_preset(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            install_preset.install("laravel", root=root, skip_docker_validate=True)

            profile = json.loads((root / ".devctl.json").read_text(encoding="utf-8"))
            self.assertEqual(profile["extra_port_envs"], ["PORT_DB", "PORT_REDIS"])
            self.assertEqual(profile["preferred_ports"], [8080, 5432, 6379])

    def test_switching_preset_drops_ports_the_new_stack_does_not_use(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            install_preset.install("laravel", root=root, skip_docker_validate=True)
            _git(root, "add", "-A")
            _git(root, "commit", "-q", "-m", "install laravel")

            install_preset.install("next", root=root, skip_docker_validate=True)

            profile = json.loads((root / ".devctl.json").read_text(encoding="utf-8"))
            self.assertEqual(profile["extra_port_envs"], ["PORT_DB"])
            self.assertEqual(profile["preferred_ports"], [8080, 5432])

    def test_ports_devctl_already_allocated_are_kept(self):
        """Rewriting an allocated port would move a running site to a new one."""
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            profile_path = root / ".devctl.json"
            profile_path.write_text(json.dumps({
                "http_port_env": "PORT_HTTP",
                "extra_port_envs": ["PORT_DB"],
                "preferred_ports": [18080, 15432],
            }), encoding="utf-8")

            install_preset.install("laravel", root=root, force=True, skip_docker_validate=True)

            profile = json.loads(profile_path.read_text(encoding="utf-8"))
            self.assertEqual(profile["preferred_ports"], [18080, 15432, 6379])


class ManifestValidationTest(unittest.TestCase):
    def _manifest(self, root: Path, preset: str, **overrides) -> None:
        path = root / ".presets" / preset / "preset.json"
        manifest = json.loads(path.read_text(encoding="utf-8"))
        manifest.update(overrides)
        path.write_text(json.dumps(manifest), encoding="utf-8")

    def test_unknown_service_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            self._manifest(root, "laravel", services=["cassandra"])
            with self.assertRaises(install_preset.InstallPresetError):
                install_preset.install("laravel", root=root, skip_docker_validate=True)

    def test_two_services_claiming_the_same_port_are_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            self._manifest(root, "laravel", services=["postgres", "mysql"])
            with self.assertRaises(install_preset.InstallPresetError):
                install_preset.install("laravel", root=root, skip_docker_validate=True)

    def test_name_must_match_the_directory(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            self._manifest(root, "laravel", name="laravel-ish")
            with self.assertRaises(install_preset.InstallPresetError):
                install_preset.install("laravel", root=root, skip_docker_validate=True)

    def test_missing_stack_script_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            (root / ".presets/laravel/.stack/start-worker").unlink()
            with self.assertRaises(install_preset.InstallPresetError):
                install_preset.install("laravel", root=root, skip_docker_validate=True)

    def test_missing_runtime_dockerfile_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            (root / ".docker/php/Dockerfile").unlink()
            with self.assertRaises(install_preset.InstallPresetError):
                install_preset.install("laravel", root=root, skip_docker_validate=True)


class ProjectCodeGuardTest(unittest.TestCase):
    def _install_and_commit(self, root: Path, preset: str) -> None:
        install_preset.install(preset, root=root, skip_docker_validate=True)
        _git(root, "add", "-A")
        _git(root, "commit", "-q", "-m", f"install {preset}")

    def test_untouched_scaffold_is_not_project_code(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            self._install_and_commit(root, "next")
            self.assertFalse(install_preset.apps_has_project_code(root))

    def test_added_file_makes_apps_project_code(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            self._install_and_commit(root, "next")
            (root / "apps/src").mkdir()
            (root / "apps/src/app.ts").write_text("export const a = 1\n", encoding="utf-8")
            _git(root, "add", "-A")
            _git(root, "commit", "-q", "-m", "app code")

            self.assertTrue(install_preset.apps_has_project_code(root))
            with self.assertRaises(install_preset.InstallPresetError):
                install_preset.install("laravel", root=root, skip_docker_validate=True)

    def test_edited_scaffold_file_makes_apps_project_code(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            self._install_and_commit(root, "next")
            (root / "apps/package.json").write_text('{"name": "real"}\n', encoding="utf-8")
            _git(root, "add", "-A")
            _git(root, "commit", "-q", "-m", "edit")

            self.assertTrue(install_preset.apps_has_project_code(root))

    def test_force_overrides_the_guard(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            self._install_and_commit(root, "next")
            (root / "apps/app.ts").write_text("export const a = 1\n", encoding="utf-8")
            _git(root, "add", "-A")
            _git(root, "commit", "-q", "-m", "app code")

            install_preset.install("laravel", root=root, force=True, skip_docker_validate=True)
            self.assertTrue((root / "apps/composer.json").is_file())
            self.assertFalse((root / "apps/app.ts").exists())

    def test_dependency_dirs_do_not_count_as_project_code(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            self._install_and_commit(root, "next")
            (root / "apps/node_modules/pkg").mkdir(parents=True)
            (root / "apps/node_modules/pkg/index.js").write_text("//\n", encoding="utf-8")

            self.assertFalse(install_preset.apps_has_project_code(root))

    def test_dir_merely_prefixed_with_a_dependency_name_is_project_code(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            self._install_and_commit(root, "next")
            (root / "apps/node_modules_old").mkdir()
            (root / "apps/node_modules_old/keep.js").write_text("//\n", encoding="utf-8")

            self.assertTrue(install_preset.apps_has_project_code(root))

    def test_same_content_in_a_different_file_is_project_code(self):
        """Content hashes must stay keyed by path, or a rename reads as untouched."""
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            self._install_and_commit(root, "next")
            apps = root / "apps"
            (apps / "package.json").rename(apps / "package.json.bak")

            self.assertTrue(install_preset.apps_has_project_code(root))


class RegenerateActiveMakefileTest(unittest.TestCase):
    def test_rebuilds_active_makefile_without_touching_apps(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            install_preset.install("next", root=root, skip_docker_validate=True)
            (root / "apps/app.ts").write_text("export const a = 1\n", encoding="utf-8")
            (root / ".make/active.mk").unlink()

            self.assertEqual(install_preset.regenerate_active_makefile(root), "next")

            active = (root / ".make/active.mk").read_text(encoding="utf-8")
            self.assertIn("next-only:", active)
            self.assertNotIn("laravel-only:", active)
            self.assertTrue((root / "apps/app.ts").is_file())

    def test_raises_when_no_preset_is_installed(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = make_repo(Path(tmp))
            with self.assertRaises(install_preset.InstallPresetError):
                install_preset.regenerate_active_makefile(root)


if __name__ == "__main__":
    unittest.main(verbosity=2)
