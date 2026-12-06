def escape_formula(text: str) -> str:
    if text.lstrip().startswith(('=', '+', '-', '@')):
        return "'" + text

    return text
