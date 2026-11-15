"""Write the API contract to openapi.json (docs are disabled in production).

Use it to generate the React and Android API clients:
    python -m scripts.export_openapi
"""

import json
from pathlib import Path

from app.main import app

OUTPUT = Path("openapi.json")


def main() -> int:
    OUTPUT.write_text(json.dumps(app.openapi(), indent=2), encoding="utf-8")
    print(f"Wrote {OUTPUT.resolve()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
