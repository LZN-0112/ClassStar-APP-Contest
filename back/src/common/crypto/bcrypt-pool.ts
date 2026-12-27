import { Worker } from 'node:worker_threads';
import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as bcrypt from 'bcryptjs';

/**
 * bcrypt 运算线程池：
 * bcryptjs 为纯 JS 同步计算（单次 cost=10 约 50–120ms），并发登录时在主线程串行执行会阻塞事件循环，
 * 导致接口 p95 随并发线性飙升。此处在生产构建（dist）下用 worker_threads 并行执行，
 * 单元测试（Jest 源码模式）或工作线程文件缺失时回退为 async bcryptjs 调用。
 */
const POOL_SIZE = Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2) || 2));
const WORKER_FILE = path.join(__dirname, 'bcrypt.worker.js');
const USE_WORKER =
  !process.env.JEST_WORKER_ID && !process.env.TS_JEST && fs.existsSync(WORKER_FILE);

interface BcryptJob {
  id: number;
  op: 'hash' | 'compare';
  plain: string;
  hash?: string;
  rounds?: number;
}

interface Slot {
  worker: Worker | null;
  busy: boolean;
  currentId: number;
}

const pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void; job: BcryptJob }>();
const queue: BcryptJob[] = [];
const slots: Slot[] = Array.from({ length: POOL_SIZE }, () => ({ worker: null, busy: false, currentId: 0 }));
let seq = 0;

function directRun(job: BcryptJob): Promise<any> {
  return job.op === 'hash'
    ? bcrypt.hash(job.plain, job.rounds ?? 10)
    : bcrypt.compare(job.plain, job.hash ?? '');
}

function settle(id: number, ok: boolean, value: any) {
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  if (ok) p.resolve(value);
  else p.reject(new Error(value || 'bcrypt 运算失败'));
}

function pump() {
  while (queue.length) {
    const slot = slots.find((s) => !s.busy);
    if (!slot) return;
    const job = queue.shift()!;
    slot.busy = true;
    slot.currentId = job.id;
    try {
      if (!slot.worker) {
        const w = new Worker(WORKER_FILE);
        w.unref();
        w.on('message', (m: any) => {
          if (slot.currentId === m.id) {
            slot.busy = false;
            slot.currentId = 0;
          }
          settle(m.id, Boolean(m.ok), m.ok ? m.result : m.error);
          pump();
        });
        const fail = (reason?: any) => {
          if (slot.worker === w) {
            slot.worker = null;
            const curId = slot.currentId;
            slot.busy = false;
            slot.currentId = 0;
            if (curId) {
              const cur = pending.get(curId);
              if (cur) {
                // 工作线程异常时回退主线程完成当前任务，避免请求失败
                directRun(cur.job).then(
                  (v) => settle(cur.job.id, true, v),
                  (e) => settle(cur.job.id, false, e?.message || String(e)),
                );
              }
            }
            pump();
          }
        };
        w.on('error', fail);
        w.on('exit', (code) => fail(new Error(`bcrypt worker exited (${code})`)));
        slot.worker = w;
      }
      slot.worker.postMessage(job);
    } catch (e: any) {
      slot.busy = false;
      slot.currentId = 0;
      directRun(job).then(
        (v) => settle(job.id, true, v),
        (err) => settle(job.id, false, err?.message || String(err)),
      );
    }
  }
}

function dispatch(partial: Omit<BcryptJob, 'id'>): Promise<any> {
  if (!USE_WORKER) return directRun({ id: 0, ...partial });
  return new Promise((resolve, reject) => {
    const job: BcryptJob = { id: ++seq, ...partial };
    pending.set(job.id, { resolve, reject, job });
    queue.push(job);
    pump();
  });
}

export function hashPassword(plain: string, rounds = 10): Promise<string> {
  return dispatch({ op: 'hash', plain, rounds });
}

export function comparePassword(plain: string, hash: string): Promise<boolean> {
  return dispatch({ op: 'compare', plain, hash: hash || '' });
}
