import { Server } from "node:http";
// Playground's Express server does not expose a listen-host option. Constrain its
// numeric-port listen overload to loopback before boot, including during setup.
const original = Server.prototype.listen;
Server.prototype.listen = function (port, ...args) {
  if (typeof port === "number") {
    const callback = args.find((value) => typeof value === "function");
    return original.call(
      this,
      port,
      "127.0.0.1",
      ...(callback ? [callback] : []),
    );
  }
  return original.call(this, port, ...args);
};
