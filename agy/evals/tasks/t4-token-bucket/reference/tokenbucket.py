import threading
import time


class TokenBucket:
    def __init__(self, rate, burst, clock=time.monotonic):
        if rate <= 0 or burst < 1:
            raise ValueError("rate must be > 0 and burst >= 1")
        self.rate, self.burst, self.clock = rate, burst, clock
        self._lock = threading.Lock()
        self._tokens = float(burst)
        self._last = clock()

    def _refill(self):
        now = self.clock()
        if now > self._last:
            self._tokens = min(float(self.burst), self._tokens + (now - self._last) * self.rate)
            self._last = now

    def _check(self, n):
        if n < 1 or n > self.burst:
            raise ValueError("n must be between 1 and burst")

    def try_acquire(self, n=1):
        self._check(n)
        with self._lock:
            self._refill()
            if self._tokens >= n - 1e-9:
                self._tokens = max(0.0, self._tokens - n)
                return True
            return False

    def wait_time(self, n=1):
        self._check(n)
        with self._lock:
            self._refill()
            return max(0.0, (n - self._tokens) / self.rate)
