import threading
import time
from collections import OrderedDict


class Client:
    """Thin wrapper over a transport callable; fetches the body for a URL, with a TTL + LRU cache."""

    def __init__(self, transport, ttl=60.0, max_entries=128, clock=time.monotonic):
        self.transport = transport
        self.ttl = ttl
        self.max_entries = max_entries
        self.clock = clock
        self._cache = OrderedDict()   # url -> (fetched_at, body)
        self._lock = threading.Lock()

    def get(self, url):
        with self._lock:
            hit = self._cache.get(url)
            if hit is not None and self.clock() - hit[0] <= self.ttl:
                self._cache.move_to_end(url)
                return hit[1]
            self._cache.pop(url, None)
        body = self.transport(url)            # outside the lock; a failure caches nothing
        with self._lock:
            self._cache[url] = (self.clock(), body)
            self._cache.move_to_end(url)
            while len(self._cache) > self.max_entries:
                self._cache.popitem(last=False)
        return body
