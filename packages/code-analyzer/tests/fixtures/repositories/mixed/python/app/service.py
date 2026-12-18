from .models import User as Account


def create() -> Account:
    return Account()
