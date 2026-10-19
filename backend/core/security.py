from typing import Optional


def is_masked_key(val: Optional[str]) -> bool:
    """Check if an API key contains masking characters."""
    if not val:
        return False
    return any(c in val for c in ("•", "\u2022", "â€¢", "\x80\xa2", "****", "...."))
