"""The WhatsApp bridge port OMA saves when the Console saves WhatsApp: never the Console's own 3000."""

import socket

from gateway.config import Platform, load_gateway_config
from hermes_cli.oma_workspace import channels


def _gateway_port():
    whatsapp = load_gateway_config().platforms.get(Platform.WHATSAPP)
    return (whatsapp.extra if whatsapp else {}).get("bridge_port")


def test_saves_a_free_port_the_gateway_reads_and_keeps_it(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    (tmp_path / "config.yaml").write_text("# Keep this comment\nmodel: test\n")
    sibling = tmp_path / "profiles/ops/platforms/whatsapp/bridge_port"
    sibling.parent.mkdir(parents=True)
    claimed = next(port for port in channels.WHATSAPP_BRIDGE_PORTS if channels._bridge_port_is_free(port))
    sibling.write_text(str(claimed))
    with socket.socket() as held:  # a live listener on the next candidate, as the Console is on 3000
        held.bind(("127.0.0.1", next(port for port in channels.WHATSAPP_BRIDGE_PORTS
                                     if port != claimed and channels._bridge_port_is_free(port))))
        held.listen()
        busy = held.getsockname()[1]
        channels.reserve_whatsapp_bridge_port(tmp_path)
    port = _gateway_port()
    assert port in channels.WHATSAPP_BRIDGE_PORTS and port not in (claimed, busy)
    assert "# Keep this comment" in (tmp_path / "config.yaml").read_text()
    channels.reserve_whatsapp_bridge_port(tmp_path)
    assert _gateway_port() == port, "a saved port stays across relinks"


def test_a_port_the_owner_chose_is_left_alone(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    (tmp_path / "config.yaml").write_text("platforms:\n  whatsapp:\n    extra:\n      bridge_port: 3555\n")
    channels.reserve_whatsapp_bridge_port(tmp_path)
    assert _gateway_port() == 3555
    record = tmp_path / "platforms/whatsapp/bridge_port"  # recorded while this agent served as a secondary
    (tmp_path / "config.yaml").write_text("model: test\n")
    record.parent.mkdir(parents=True)
    record.write_text("3777")
    channels.reserve_whatsapp_bridge_port(tmp_path)
    assert _gateway_port() is None
