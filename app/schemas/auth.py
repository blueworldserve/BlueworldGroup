import uuid
from datetime import datetime

from pydantic import EmailStr, Field, computed_field, field_validator, model_validator

from models.admin_user import AdminRole, AdminStatus
from schemas.base import CamelModel
from core.access_guard import password_problem
from core.permissions import readable_resources, writable_resources


class LoginRequest(CamelModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)  # capped so nobody can make the server hash a giant string


class AdminUserOut(CamelModel):
    id: uuid.UUID
    email: EmailStr
    full_name: str | None = None
    role: AdminRole
    status: AdminStatus
    is_superuser: bool
    created_at: datetime

    @computed_field
    @property
    def writable(self) -> list[str]:
        return writable_resources(self.role, self.is_superuser)

    @computed_field
    @property
    def readable(self) -> list[str]:
        return readable_resources(self.role, self.is_superuser)


class LoginResponse(CamelModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: AdminUserOut


class AuthTokens(CamelModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


class RefreshRequest(CamelModel):
    refresh_token: str | None = None  # empty when the refresh token travels in the httpOnly cookie


class RequestAccessRequest(CamelModel):
    email: EmailStr = Field(max_length=254)
    password: str = Field(min_length=10, max_length=128)
    full_name: str = Field(min_length=2, max_length=120)
    requested_role: AdminRole
    website: str | None = Field(default=None, max_length=200)  # honeypot: real people never see or fill this

    @field_validator("full_name")
    @classmethod
    def _clean_name(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 2 or any(ord(c) < 32 for c in v):
            raise ValueError("Please enter your full name.")
        return v

    @model_validator(mode="after")
    def _check_password(self):
        problem = password_problem(self.password, str(self.email))
        if problem:
            raise ValueError(problem)
        return self


class RoleChange(CamelModel):
    role: AdminRole


class AccessDecision(CamelModel):
    approve: bool
    role_override: AdminRole | None = None