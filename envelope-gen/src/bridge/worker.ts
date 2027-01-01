// #013 iOS engine worker: one request per message, replies posted back to the host page.
import { handle, type EngineReply, type EngineRequest } from './protocol';

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<EngineRequest>) => void) | null;
  postMessage: (r: EngineReply) => void;
};
scope.onmessage = (e) => void handle(e.data, (r) => scope.postMessage(r));
