import re
import unicodedata

_ARTICLE_RE = re.compile(r"^(?:(?:le|la|les|un|une|des)\s+|l')")


def normalize_lemma(text: str) -> str:
    """Reduce a written form to its map key: no case, no leading article, accents kept."""
    if not text:
        return ""
    text = unicodedata.normalize("NFC", text).replace("’", "'").strip().lower()
    text = _ARTICLE_RE.sub("", text, count=1)
    return " ".join(text.split())
