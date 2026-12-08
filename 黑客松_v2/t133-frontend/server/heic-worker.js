import { readFile } from 'node:fs/promises';
import { parentPort, workerData } from 'node:worker_threads';
import decode from 'heic-decode';

const { data, width, height } = await decode({ buffer: await readFile(workerData) });
parentPort.postMessage({ data, width, height }, [data.buffer]);
