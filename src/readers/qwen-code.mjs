// Qwen Code reader: ~/.qwen (or $QWEN_HOME / $QWEN_RUNTIME_DIR). Shares gemini-cli.mjs, which documents both formats and sources.
import { makeReader } from './gemini-cli.mjs';

const qwen = makeReader({ id: 'qwen-code', label: 'Qwen Code', tool: 'Qwen Code', dir: '.qwen', homeEnv: 'QWEN_HOME', qwen: true });
export const id = qwen.id;
export const label = qwen.label;
export const detect = qwen.detect;
export const read = qwen.read;
