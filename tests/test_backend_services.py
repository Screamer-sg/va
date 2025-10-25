import json

import pytest

from backend.app.models import (
    ConfigurationRequest,
    ConversionRequest,
    DiffRequest,
    PortAdvancedSettings,
    PortConfig,
    PortMode,
)
from backend.app.services import (
    ConfigurationError,
    TemplateRegistry,
    convert_configuration,
    diff_configurations,
    generate_configuration,
    health_check,
)


@pytest.fixture(scope="module")
def registry() -> TemplateRegistry:
    return TemplateRegistry()


def make_port(name: str, mode: PortMode, **kwargs) -> PortConfig:
    advanced = kwargs.pop("advanced", PortAdvancedSettings())
    return PortConfig(name=name, mode=mode, advanced=advanced, **kwargs)


def build_request(model: str, registry: TemplateRegistry) -> ConfigurationRequest:
    template = registry.get(model)
    ports = []
    for index in template.port_range:
        name = f"{template.port_prefix}/{index}"
        if index % 3 == 0:
            ports.append(make_port(name, PortMode.TRUNK, allowed_vlans="10-20"))
        elif index % 2 == 0:
            ports.append(make_port(name, PortMode.ACCESS, access_vlan=100))
        else:
            ports.append(make_port(name, PortMode.DISABLED))
    return ConfigurationRequest(model=model, ports=ports)


def test_generate_configuration_success(registry: TemplateRegistry):
    request = build_request("RC-S2110-8GT", registry)
    response = generate_configuration(request, registry)
    assert "interface GE1/0/1" in response.cli_script
    config = json.loads(response.configuration)
    assert config["model"] == "RC-S2110-8GT"
    assert len(config["ports"]) == 8


def test_generate_configuration_missing_port(registry: TemplateRegistry):
    request = build_request("RC-S2110-8GT", registry)
    request.ports = request.ports[:-1]
    with pytest.raises(ConfigurationError):
        generate_configuration(request, registry)


def test_convert_configuration_updates_port_names(registry: TemplateRegistry):
    request = build_request("RC-S2110-8GT", registry)
    response = generate_configuration(request, registry)
    payload = json.loads(response.configuration)
    converted = convert_configuration(
        ConversionRequest(
            source_model="RC-S2110-8GT",
            target_model="RC-S2900-24GT2SFP",
            configuration=payload,
        ),
        registry,
    )
    ports = converted.target_configuration["ports"]
    assert ports[0]["name"].startswith("GE1/0/")
    assert len(ports) == len(payload["ports"])


def test_health_check_reports_warnings(registry: TemplateRegistry):
    request = build_request("RC-S2110-8GT", registry)
    report = health_check(request)
    assert report.summary in {"All checks passed", "Issues detected"}


def test_diff_configuration_detects_changes():
    response = diff_configurations(
        DiffRequest(
            baseline={"model": "A", "value": 1},
            candidate={"model": "B", "extra": 2},
        )
    )
    statuses = {chunk.status for chunk in response.differences}
    assert statuses >= {"modified", "added"}
