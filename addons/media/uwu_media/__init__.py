"""The media service: the add-on that does a run's heavy media work on the engine's own server (ADR-098).

The engine's workflow starts a run here and waits. This service works the run's stages one at a time, says
how far it is in reports that are complete every time, and tells the engine when the run has ended. It
holds no customer credential and publishes no port: the engine reaches it by name on their shared network.
"""

VERSION = '0.10.0'
