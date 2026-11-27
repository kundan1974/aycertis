-- Allow Django's test runner to create/drop the test database with the app user
GRANT ALL PRIVILEGES ON `test\_aycertis`.* TO 'aycertis_user'@'%';
FLUSH PRIVILEGES;
