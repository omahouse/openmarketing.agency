"""One campaign operation runs at a time, and one that is killed never blocks the next."""

from pathlib import Path
import subprocess
import sys

import pytest

from hermes_cli.oma_campaigns.install import _install_lock

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def config(tmp_path):
    path = tmp_path / "campaigns/demo/config.yaml"
    path.parent.mkdir(parents=True)
    return path


def lock_folder(config):
    return config.parent.parent / ".install-lock"


def test_only_one_operation_runs_at_a_time(config):
    with _install_lock(config):
        with pytest.raises(ValueError, match="Another campaign operation is running"):
            with _install_lock(config):
                pass
        assert lock_folder(config).is_dir()
    with _install_lock(config):
        pass


def test_the_lock_folder_goes_even_when_the_operation_fails(config):
    with pytest.raises(RuntimeError):
        with _install_lock(config):
            raise RuntimeError("failed")
    assert not lock_folder(config).exists()


def test_a_folder_left_by_an_older_version_does_not_block(config):
    lock_folder(config).mkdir()
    with _install_lock(config):
        pass
    assert not lock_folder(config).exists()


def test_a_killed_operation_does_not_block_the_next(config):
    code = ("import sys, time\nfrom pathlib import Path\n"
            "from hermes_cli.oma_campaigns.install import _install_lock\n"
            "with _install_lock(Path(sys.argv[1])):\n    print('held', flush=True)\n    time.sleep(60)\n")
    with subprocess.Popen([sys.executable, "-c", code, str(config)], cwd=ROOT, text=True,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as holder:
        try:
            assert holder.stdout.readline() == "held\n"
            with pytest.raises(ValueError, match="Another campaign operation is running"):
                with _install_lock(config):
                    pass
        finally:
            holder.kill()
    assert lock_folder(config).is_dir()
    with _install_lock(config):
        pass
    assert not lock_folder(config).exists()


def test_a_lock_folder_that_cannot_be_removed_does_not_block_the_next(config):
    stray = lock_folder(config) / "stray"
    with pytest.raises(OSError):
        with _install_lock(config):
            stray.touch()
    stray.unlink()
    with _install_lock(config):
        pass
    assert not lock_folder(config).exists()
