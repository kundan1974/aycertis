from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    ROLE_CHOICES = [
        ('admin', 'Admin'),
        ('inventory_manager', 'Inventory Manager'),
        ('hr', 'HR'),
        ('sales', 'Sales'),
    ]
    role = models.CharField(max_length=32, choices=ROLE_CHOICES, default='sales')
    department = models.CharField(max_length=64, blank=True, null=True)

    def save(self, *args, **kwargs):
        # Ensure Django superusers always hold the admin role for consistent RBAC & UI access
        if self.is_superuser and self.role != 'admin':
            self.role = 'admin'
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.username} ({self.role})"
