Create `duration.py` in the current directory with `parse_duration(s: str) -> int` returning total seconds.
Accepts units d,h,m,s, each at most once, in descending order (d>h>m>s), no spaces, e.g. "1d2h3m4s", "90s", "2h".
Reject with ValueError: empty string, unknown unit, repeated unit, out-of-order units, missing number, missing unit, negative or non-digit numbers, leading/trailing whitespace.
Also create `test_duration.py` (stdlib unittest) covering every rule. Run it with `python3 -m unittest` and make sure it passes. Touch no other files.
