from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

User = get_user_model()


class AuthSecurityTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            username='admin_user',
            email='admin@aycertis.test',
            password='StrongPassword123!',
            role='admin',
        )
        self.sales = User.objects.create_user(
            username='sales_user',
            email='sales@aycertis.test',
            password='StrongPassword123!',
            role='sales',
        )
        self.register_url = reverse('register')
        self.login_url = reverse('login')
        self.logout_url = reverse('logout')
        self.profile_url = reverse('profile')

    def test_anonymous_cannot_self_register(self):
        res = self.client.post(
            self.register_url,
            {
                'username': 'attacker',
                'email': 'attacker@evil.test',
                'password': 'StrongPassword123!',
                'password2': 'StrongPassword123!',
                'role': 'admin',
            },
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertFalse(User.objects.filter(username='attacker').exists())

    def test_non_admin_cannot_register_user(self):
        self.client.force_authenticate(user=self.sales)
        res = self.client.post(
            self.register_url,
            {
                'username': 'escalated',
                'email': 'esc@aycertis.test',
                'password': 'StrongPassword123!',
                'password2': 'StrongPassword123!',
                'role': 'admin',
            },
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(User.objects.filter(username='escalated').exists())

    def test_admin_can_register_user(self):
        self.client.force_authenticate(user=self.admin)
        res = self.client.post(
            self.register_url,
            {
                'username': 'inv_mgr',
                'email': 'inv@aycertis.test',
                'password': 'StrongPassword123!',
                'password2': 'StrongPassword123!',
                'role': 'inventory_manager',
                'department': 'Supply Chain',
            },
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        created = User.objects.get(username='inv_mgr')
        self.assertEqual(created.role, 'inventory_manager')

    def test_login_profile_and_logout_blacklists_token(self):
        login_res = self.client.post(
            self.login_url,
            {'username': 'sales_user', 'password': 'StrongPassword123!'},
            format='json',
        )
        self.assertEqual(login_res.status_code, status.HTTP_200_OK)
        access = login_res.data['access']
        refresh = login_res.data['refresh']

        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {access}')
        profile_res = self.client.get(self.profile_url)
        self.assertEqual(profile_res.status_code, status.HTTP_200_OK)
        self.assertEqual(profile_res.data['role'], 'sales')

        logout_res = self.client.post(self.logout_url, {'refresh': refresh}, format='json')
        self.assertEqual(logout_res.status_code, status.HTTP_205_RESET_CONTENT)

        # Blacklisted refresh token must no longer refresh
        refresh_res = self.client.post(reverse('token_refresh'), {'refresh': refresh}, format='json')
        self.assertEqual(refresh_res.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_superuser_automatically_gets_admin_role(self):
        su = User.objects.create_superuser(
            username='root_admin',
            email='root@aycertis.test',
            password='StrongPassword123!',
        )
        self.assertEqual(su.role, 'admin')
        self.client.force_authenticate(user=su)
        res = self.client.get(self.profile_url)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data['role'], 'admin')
