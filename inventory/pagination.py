"""Pagination helpers for Aycertis API endpoints."""

from rest_framework.pagination import LimitOffsetPagination


class OptionalLimitOffsetPagination(LimitOffsetPagination):
    """
    Applies limit/offset pagination only when the client passes `limit` or `offset`.
    This keeps dropdown endpoints backward-compatible (returning full arrays) while
    honoring `?limit=5` on dashboard widgets and paginated list views.
    """

    default_limit = None
    max_limit = 500
