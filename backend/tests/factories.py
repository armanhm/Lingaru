"""factory-boy factories shared by the whole test suite.

The root conftest builds its ``user`` fixture on UserFactory. A test that needs
a learner with other settings calls ``UserFactory(target_language="en", ...)``.
"""

import factory
from django.contrib.auth import get_user_model
from factory.django import DjangoModelFactory, Password

DEFAULT_PASSWORD = "testpass123!"


class UserFactory(DjangoModelFactory):
    class Meta:
        model = get_user_model()
        skip_postgeneration_save = True

    username = factory.Sequence(lambda n: f"learner{n}")
    email = factory.LazyAttribute(lambda u: f"{u.username}@example.com")
    password = Password(DEFAULT_PASSWORD)
    target_language = "fr"
