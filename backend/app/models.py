from __future__ import annotations

from enum import Enum
from typing import List, Optional

from pydantic import BaseModel, Field, validator


class PortMode(str, Enum):
    ACCESS = "access"
    TRUNK = "trunk"
    QINQ = "qinq"
    DISABLED = "disabled"


class PortAdvancedSettings(BaseModel):
    description: Optional[str] = None
    speed: Optional[str] = Field(
        default=None,
        description="Speed setting such as 'auto', '1G', '100M'.",
    )
    duplex: Optional[str] = Field(
        default=None,
        description="Duplex mode such as 'auto', 'full', 'half'.",
    )
    storm_control: Optional[str] = Field(
        default=None,
        description="Storm control configuration snippet.",
    )
    note: Optional[str] = None


class PortConfig(BaseModel):
    name: str
    mode: PortMode
    access_vlan: Optional[int] = Field(default=None, ge=1, le=4094)
    allowed_vlans: Optional[str] = None
    outer_vlan: Optional[int] = Field(default=None, ge=1, le=4094)
    inner_vlan: Optional[int] = Field(default=None, ge=1, le=4094)
    advanced: PortAdvancedSettings = Field(default_factory=PortAdvancedSettings)

    @validator("allowed_vlans")
    def validate_allowed_vlans(cls, value: Optional[str], values):
        mode = values.get("mode")
        if mode == PortMode.TRUNK:
            if not value:
                raise ValueError("allowed_vlans is required for trunk mode")
            parts = [segment.strip() for segment in value.split(",") if segment.strip()]
            if not parts:
                raise ValueError("allowed_vlans cannot be empty for trunk mode")
            for segment in parts:
                if "-" in segment:
                    start, _, end = segment.partition("-")
                    if not start.isdigit() or not end.isdigit():
                        raise ValueError("Invalid VLAN range format")
                    if not (1 <= int(start) <= int(end) <= 4094):
                        raise ValueError("VLAN range must be between 1 and 4094")
                else:
                    if not segment.isdigit():
                        raise ValueError("allowed_vlans must contain integers or ranges")
                    vlan_id = int(segment)
                    if not (1 <= vlan_id <= 4094):
                        raise ValueError("VLAN ids must be between 1 and 4094")
        return value

    @validator("access_vlan")
    def validate_access_vlan(cls, value: Optional[int], values):
        mode = values.get("mode")
        if mode == PortMode.ACCESS and value is None:
            raise ValueError("access_vlan is required for access mode")
        return value

    @validator("outer_vlan", "inner_vlan", always=True)
    def validate_qinq(cls, value: Optional[int], values, field):
        mode = values.get("mode")
        if mode == PortMode.QINQ:
            if values.get("outer_vlan") is None or values.get("inner_vlan") is None:
                raise ValueError("outer_vlan and inner_vlan are required for QinQ mode")
        return value


class PortTemplate(BaseModel):
    ports: List[PortConfig]


class ConfigurationRequest(BaseModel):
    model: str = Field(..., description="Raisecom switch model identifier")
    ports: List[PortConfig]
    metadata: Optional[dict] = Field(default_factory=dict)


class ConfigurationResponse(BaseModel):
    cli_script: str
    configuration: str
    metadata: dict


class ConversionRequest(BaseModel):
    source_model: str
    target_model: str
    configuration: dict


class ConversionResponse(BaseModel):
    target_configuration: dict
    notes: List[str] = Field(default_factory=list)


class HealthReport(BaseModel):
    issues: List[str] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    summary: str = "All checks passed"


class DiffRequest(BaseModel):
    baseline: dict
    candidate: dict


class DiffChunk(BaseModel):
    key: str
    baseline_value: Optional[str]
    candidate_value: Optional[str]
    status: str


class DiffResponse(BaseModel):
    differences: List[DiffChunk]


class ProfileMetadata(BaseModel):
    name: str
    description: Optional[str] = None


class Profile(BaseModel):
    metadata: ProfileMetadata
    configuration: ConfigurationRequest
