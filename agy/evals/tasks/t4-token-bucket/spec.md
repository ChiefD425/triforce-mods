Create `tokenbucket.py` with `class TokenBucket(rate, burst, clock=time.monotonic)`. Stdlib only.
- Tokens refill continuously at `rate` tokens per second up to a maximum of `burst`; the bucket starts full. Constructor raises ValueError if rate <= 0 or burst < 1.
- `try_acquire(n=1) -> bool`: if at least n tokens are available take exactly n and return True; otherwise take nothing and return False. A failed call must not consume tokens. n < 1 or n > burst raises ValueError.
- `wait_time(n=1) -> float`: seconds until n tokens will be available at the current refill rate (0.0 if they are available now). Same ValueError rule for n.
- Time comes only from `clock()`. If the clock ever goes backwards, treat it as no time having elapsed (never negative refill, never an exception).
- The object is shared by many threads: over any interval the total granted must never exceed burst + rate * elapsed. `clock` may be slow or yield to other threads, so do not assume a call sequence is uninterrupted.
Add `test_tokenbucket.py` (stdlib unittest) that passes. Touch no other files.
