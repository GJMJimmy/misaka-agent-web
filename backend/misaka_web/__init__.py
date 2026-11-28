"""misaka-web: a web front end for the MISAKA research agent system.

The backend hosts Last Order's session in-process the same way ``misaka chat``
does, bridges engine events to the browser over WebSocket, and reads research
state from the board database -- the TUI is one subscriber to the engine, and
so is this.
"""
