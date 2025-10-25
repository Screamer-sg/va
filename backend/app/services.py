from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Iterable, List

from .models import (
    ConfigurationRequest,
    ConfigurationResponse,
    ConversionRequest,
    ConversionResponse,
    DiffChunk,
    DiffRequest,
    DiffResponse,
    HealthReport,
    PortConfig,
    PortMode,
)

DATA_DIR = Path(__file__).resolve().parent / "data"
MODELS_FILE = DATA_DIR / "models.json"
TEMPLATES_DIR = DATA_DIR / "templates"


class ConfigurationError(Exception):
    """Raised when the requested configuration cannot be generated."""


@dataclass
class ModelTemplate:
    name: str
    port_prefix: str
    port_range: Iterable[int]
    metadata: Dict[str, str]

    @classmethod
    def from_dict(cls, payload: Dict[str, str]) -> "ModelTemplate":
        ports = payload.get("ports", {})
        start = int(ports.get("start", 1))
        end = int(ports.get("end", start))
        return cls(
            name=payload["name"],
            port_prefix=ports.get("prefix", "GE1/0"),
            port_range=range(start, end + 1),
            metadata={k: v for k, v in payload.items() if k not in {"name", "ports"}},
        )


class TemplateRegistry:
    def __init__(self) -> None:
        self._models = self._load_models()

    def _load_models(self) -> Dict[str, ModelTemplate]:
        if not MODELS_FILE.exists():
            raise ConfigurationError("models.json not found")
        with MODELS_FILE.open("r", encoding="utf-8") as handle:
            data = json.load(handle)
        return {entry["name"]: ModelTemplate.from_dict(entry) for entry in data["models"]}

    @property
    def models(self) -> List[str]:
        return list(self._models.keys())

    def get(self, model_name: str) -> ModelTemplate:
        try:
            return self._models[model_name]
        except KeyError as exc:
            raise ConfigurationError(f"Unknown model '{model_name}'") from exc


def _build_port_name(template: ModelTemplate, index: int) -> str:
    return f"{template.port_prefix}/{index}"


def _render_port_cli(port: PortConfig) -> List[str]:
    commands: List[str] = [f"interface {port.name}"]
    if port.mode == PortMode.DISABLED:
        commands.append(" shutdown")
    elif port.mode == PortMode.ACCESS:
        commands.extend([" switchport mode access", f" switchport access vlan {port.access_vlan}"])
    elif port.mode == PortMode.TRUNK:
        commands.extend([" switchport mode trunk", f" switchport trunk allowed vlan {port.allowed_vlans}"])
    elif port.mode == PortMode.QINQ:
        commands.extend(
            [
                " switchport mode dot1q-tunnel",
                f" switchport access vlan {port.outer_vlan}",
                f" dot1q-tunnel inner-vlan {port.inner_vlan}",
            ]
        )
    if port.advanced.description:
        commands.append(f" description {port.advanced.description}")
    if port.advanced.speed:
        commands.append(f" speed {port.advanced.speed}")
    if port.advanced.duplex:
        commands.append(f" duplex {port.advanced.duplex}")
    if port.advanced.storm_control:
        commands.append(f" storm-control {port.advanced.storm_control}")
    commands.append(" exit")
    return commands


def generate_configuration(request: ConfigurationRequest, registry: TemplateRegistry | None = None) -> ConfigurationResponse:
    registry = registry or TemplateRegistry()
    template = registry.get(request.model)

    provided_ports = {port.name for port in request.ports}
    expected_ports = {_build_port_name(template, index) for index in template.port_range}

    missing_ports = expected_ports - provided_ports
    if missing_ports:
        raise ConfigurationError(f"Missing configuration for ports: {', '.join(sorted(missing_ports))}")

    cli_commands: List[str] = []
    config_blob = {
        "model": request.model,
        "ports": [port.dict() for port in request.ports],
        "metadata": request.metadata,
    }

    for port in request.ports:
        cli_commands.extend(_render_port_cli(port))

    cli_script = "\n".join(cli_commands)
    configuration = json.dumps(config_blob, indent=2)

    metadata = {
        "model": request.model,
        "port_count": len(request.ports),
        "generated_by": "Raisecom Configurator v6.2",
    }
    metadata.update(request.metadata or {})

    return ConfigurationResponse(cli_script=cli_script, configuration=configuration, metadata=metadata)


def convert_configuration(request: ConversionRequest, registry: TemplateRegistry | None = None) -> ConversionResponse:
    registry = registry or TemplateRegistry()
    source = registry.get(request.source_model)
    target = registry.get(request.target_model)

    notes: List[str] = []
    if len(list(source.port_range)) != len(list(target.port_range)):
        notes.append(
            "Port count mismatch: conversion will align to target model port numbering"
        )

    target_ports = []
    for index, port_payload in enumerate(request.configuration.get("ports", []), start=1):
        port_payload = dict(port_payload)
        port_payload["name"] = _build_port_name(target, index)
        target_ports.append(port_payload)

    target_configuration = {
        "model": request.target_model,
        "ports": target_ports,
        "metadata": request.configuration.get("metadata", {}),
    }

    return ConversionResponse(target_configuration=target_configuration, notes=notes)


def health_check(configuration: ConfigurationRequest) -> HealthReport:
    issues: List[str] = []
    warnings: List[str] = []

    vlan_usage: Dict[int, str] = {}

    for port in configuration.ports:
        if port.mode == PortMode.ACCESS and port.access_vlan is not None:
            owner = vlan_usage.get(port.access_vlan)
            if owner and owner != port.name:
                warnings.append(
                    f"Access VLAN {port.access_vlan} reused on {port.name} (already on {owner})"
                )
            vlan_usage[port.access_vlan] = port.name

        if port.mode == PortMode.TRUNK and port.allowed_vlans:
            if "1" in {segment.strip() for segment in port.allowed_vlans.split(",")}:
                warnings.append(f"Port {port.name} allows VLAN 1; verify security policy")

        if port.mode == PortMode.QINQ:
            if port.outer_vlan == port.inner_vlan:
                issues.append(
                    f"Port {port.name} has identical outer and inner VLAN ({port.outer_vlan})"
                )

    summary = "All checks passed" if not issues else "Issues detected"
    return HealthReport(issues=issues, warnings=warnings, summary=summary)


def diff_configurations(request: DiffRequest) -> DiffResponse:
    differences: List[DiffChunk] = []
    baseline = request.baseline
    candidate = request.candidate

    all_keys = sorted(set(baseline.keys()) | set(candidate.keys()))
    for key in all_keys:
        base_val = baseline.get(key)
        cand_val = candidate.get(key)
        status = "unchanged"
        if base_val != cand_val:
            if key not in baseline:
                status = "added"
            elif key not in candidate:
                status = "removed"
            else:
                status = "modified"
        differences.append(
            DiffChunk(
                key=key,
                baseline_value=json.dumps(base_val, indent=2) if base_val is not None else None,
                candidate_value=json.dumps(cand_val, indent=2) if cand_val is not None else None,
                status=status,
            )
        )
    return DiffResponse(differences=differences)
