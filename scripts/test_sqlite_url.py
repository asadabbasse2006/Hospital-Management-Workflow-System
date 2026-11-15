from sqlalchemy.engine import make_url
url = make_url("sqlite:///./test.db")
print("database:", repr(url.database))
print("has 'test':", "test" in (url.database or "").lower())

