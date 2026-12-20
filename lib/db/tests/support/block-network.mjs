import net from "node:net";
import tls from "node:tls";
import { syncBuiltinESMExports } from "node:module";

function blockNetwork() {
  throw new Error("Network access is forbidden in this migration planner test.");
}

net.connect = blockNetwork;
net.createConnection = blockNetwork;
net.Socket.prototype.connect = blockNetwork;
tls.connect = blockNetwork;
syncBuiltinESMExports();
