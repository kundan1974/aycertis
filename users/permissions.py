"""Role-based access control (RBAC) permission classes for Aycertis."""

from rest_framework import permissions


def _user_role(user):
    if not user or not user.is_authenticated:
        return None
    if user.is_superuser:
        return 'admin'
    return getattr(user, 'role', None)


class IsAdminRole(permissions.BasePermission):
    """Allows access only to admin users (or Django superusers)."""

    def has_permission(self, request, view):
        return _user_role(request.user) == 'admin'


class RoleBasedPermission(permissions.BasePermission):
    """
    Base permission class enforcing role matrices by HTTP method category:
    - read_roles: GET, HEAD, OPTIONS
    - write_roles: POST, PUT, PATCH
    - delete_roles: DELETE
    """

    read_roles = ('admin',)
    write_roles = ('admin',)
    delete_roles = ('admin',)

    def has_permission(self, request, view):
        role = _user_role(request.user)
        if not role:
            return False
        if role == 'admin':
            return True
        if request.method in permissions.SAFE_METHODS:
            return role in self.read_roles
        if request.method == 'DELETE':
            return role in self.delete_roles
        return role in self.write_roles


class InventoryPermission(RoleBasedPermission):
    """Products & batches: inventory_manager/sales can read, inventory_manager can write, admin deletes."""

    read_roles = ('admin', 'inventory_manager', 'sales')
    write_roles = ('admin', 'inventory_manager')
    delete_roles = ('admin',)


class ProcurementPermission(RoleBasedPermission):
    """Manufacturers & purchase orders: inventory_manager manages procurement; sales can read manufacturers."""

    read_roles = ('admin', 'inventory_manager')
    write_roles = ('admin', 'inventory_manager')
    delete_roles = ('admin',)


class ManufacturerPermission(RoleBasedPermission):
    """Manufacturers: inventory_manager & sales can view; inventory_manager can manage; admin deletes."""

    read_roles = ('admin', 'inventory_manager', 'sales')
    write_roles = ('admin', 'inventory_manager')
    delete_roles = ('admin',)


class SalesPermission(RoleBasedPermission):
    """Customers & sale orders: sales & inventory_manager read; sales creates/updates; admin deletes."""

    read_roles = ('admin', 'inventory_manager', 'sales')
    write_roles = ('admin', 'sales')
    delete_roles = ('admin',)


class PaymentPermission(RoleBasedPermission):
    """Payments: admin, sales, and inventory_manager can read/record; admin deletes."""

    read_roles = ('admin', 'inventory_manager', 'sales')
    write_roles = ('admin', 'inventory_manager', 'sales')
    delete_roles = ('admin',)


class InventoryReportPermission(RoleBasedPermission):
    """Operational reports: admin, inventory_manager, sales can view."""

    read_roles = ('admin', 'inventory_manager', 'sales')
    write_roles = ('admin',)
    delete_roles = ('admin',)


class AuditLogPermission(RoleBasedPermission):
    """Compliance audit logs: strictly read-only for admins."""

    read_roles = ('admin',)
    write_roles = ()
    delete_roles = ()


class IsHRManager(permissions.BasePermission):
    """Allows access to Admin and HR roles."""

    def has_permission(self, request, view):
        return _user_role(request.user) in ('admin', 'hr')


class HRPermission(RoleBasedPermission):
    """Employee master records: Admin & HR read/write; Admin only deletes."""

    read_roles = ('admin', 'hr')
    write_roles = ('admin', 'hr')
    delete_roles = ('admin',)
