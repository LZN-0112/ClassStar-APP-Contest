import { parentPort } from 'node:worker_threads';
import * as bcrypt from 'bcryptjs';

interface BcryptJob {
  id: number;
  op: 'hash' | 'compare';
  plain: string;
  hash?: string;
  rounds?: number;
}

// 独立工作线程执行 CPU 密集的 bcrypt 运算，避免阻塞 NestJS 主事件循环
parentPort?.on('message', async (msg: BcryptJob) => {
  try {
    const result =
      msg.op === 'hash'
        ? await bcrypt.hash(msg.plain, msg.rounds ?? 10)
        : await bcrypt.compare(msg.plain, msg.hash ?? '');
    parentPort!.postMessage({ id: msg.id, ok: true, result });
  } catch (e: any) {
    parentPort!.postMessage({ id: msg.id, ok: false, error: e?.message || String(e) });
  }
});
