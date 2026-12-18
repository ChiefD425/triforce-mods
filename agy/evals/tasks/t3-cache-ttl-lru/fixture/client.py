import time


class Client:
    """Thin wrapper over a transport callable; fetches the body for a URL."""

    def __init__(self, transport):
        self.transport = transport

    def get(self, url):
        return self.transport(url)
