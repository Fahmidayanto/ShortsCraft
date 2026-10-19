"""ShortsCraft MCP Server Package."""
from .server import router, mcp_endpoint, mcp_get
from . import ui
from . import stdio_proxy

__all__ = ["router", "mcp_endpoint", "mcp_get", "ui", "stdio_proxy"]

