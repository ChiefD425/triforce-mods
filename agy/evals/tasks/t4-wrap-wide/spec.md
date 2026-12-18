Create `wrap.py` with `wrap(text: str, width: int) -> list[str]`: wrap text to a terminal width measured in display columns. Stdlib only (use `unicodedata`).
Column width of a character: 0 if it is a combining mark (`unicodedata.combining(ch)` is non-zero, or its category is Mn or Me); 2 if `unicodedata.east_asian_width(ch)` is "W" or "F"; otherwise 1.
Rules:
1. TypeError if text is not a str; ValueError if width < 1.
2. Split text on "\n" first; each paragraph is wrapped on its own and an empty (or all-space) paragraph yields one "" line. So wrap("", 5) == [""] and wrap("a\n\nb", 5) == ["a", "", "b"].
3. Within a paragraph, words are separated by runs of the space character " " only. Leading and trailing spaces are dropped and a run of spaces between two words on one line becomes a single space.
4. Greedy fill: append the next word to the current line (with one space) while the line's column width stays <= width; otherwise start a new line.
5. A word wider than `width` is placed as follows: finish the current line, then split the word into chunks, each holding as many whole characters as fit in `width` columns. Never separate a combining mark from the character before it, and never split a 2-column character. Every chunk except the last becomes its own line; the last chunk becomes the current line and later words may be appended to it. If a single character (with its marks) is wider than `width` (a wide character with width 1) it goes alone on its own line.
Examples: wrap("hello world foo", 11) == ["hello world", "foo"]; wrap("abcdefghij kl", 4) == ["abcd", "efgh", "ij", "kl"]; wrap("日本語のテキスト", 6) == ["日本語", "のテキ", "スト"]; wrap("ab日本 cd", 5) == ["ab日", "本 cd"]; wrap("日a", 1) == ["日", "a"].
Add `test_wrap.py` (stdlib unittest) that passes. Touch no other files.
