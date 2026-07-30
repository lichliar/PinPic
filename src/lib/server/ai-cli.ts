import { spawn, type ChildProcess } from "node:child_process";
import type { AiCliInfo } from "@/lib/ai-protocol";

interface CliDef {
  id: "kimi" | "claude";
  name: string;
  command: string;
  /** 非交互运行参数；prompt 追加在参数末尾（exe 直启）或走 stdin（shell 回退） */
  runArgs: string[];
}

const CLI_DEFS: CliDef[] = [
  { id: "kimi", name: "Kimi CLI", command: "kimi", runArgs: ["-p"] },
  { id: "claude", name: "Claude Code", command: "claude", runArgs: ["-p"] },
];

/** Windows 下 shell:true 只能 kill cmd.exe 包装，需 taskkill 杀整棵进程树 */
function killProcessTree(child: ChildProcess): void {
  if (process.platform === "win32" && child.pid) {
    spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
      stdio: "ignore",
    }).unref();
  } else {
    child.kill("SIGKILL");
  }
}

/**
 * 执行一条命令并收集 stdout。
 * - useShell=false（优先）：直接 spawn 可执行文件，prompt 放 argv，
 *   Windows 下由 CreateProcess 负责引号，彻底避开 cmd.exe 转义问题
 * - useShell=true（回退）：PATH 里的 CLI 是 .cmd 包装时必须经 shell 解析；
 *   此时 input 走 stdin，避免把含中文/引号的长 prompt 拼进命令行
 */
function execOnce(
  command: string,
  args: string[],
  input: string | null,
  timeoutMs: number,
  useShell = true,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const cmdline = [command, ...args].join(" ").slice(0, 120);
    const child = useShell
      ? spawn(cmdline, {
          shell: true,
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
        })
      : spawn(command, args, {
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
        });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      killProcessTree(child);
      reject(new Error(`命令超时（${Math.round(timeoutMs / 1000)}s）: ${cmdline}`));
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d: string) => (stdout += d));
    child.stderr.on("data", (d: string) => (stderr += d));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve(stdout);
      } else {
        const tail = stderr.trim().slice(0, 500);
        reject(new Error(`命令退出码 ${code}: ${cmdline}${tail ? ` — ${tail}` : ""}`));
      }
    });
    if (input != null) child.stdin.write(input);
    child.stdin.end();
  });
}

async function detectOne(def: CliDef): Promise<AiCliInfo> {
  const base: AiCliInfo = { id: def.id, name: def.name, available: false };
  try {
    const findCmd = process.platform === "win32" ? "where" : "which";
    const whereOut = await execOnce(findCmd, [def.command], null, 5000);
    const candidates = whereOut
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    // 优先 .exe（可脱离 shell 直接 spawn，argv 传参无转义问题）
    const path =
      candidates.find((l) => /\.exe$/i.test(l)) ?? candidates[0];
    if (!path) return base;
    // 版本号获取失败不影响可用性判断
    let version: string | undefined;
    try {
      const vOut = await execOnce(def.command, ["--version"], null, 5000);
      version = vOut
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)[0];
    } catch {
      /* 忽略 */
    }
    return { ...base, available: true, path, version };
  } catch {
    return base;
  }
}

let detectCache: Promise<AiCliInfo[]> | null = null;

/** 检测本机可用的 AI CLI（kimi / claude），模块级缓存 */
export function detectClis(): Promise<AiCliInfo[]> {
  if (!detectCache) {
    detectCache = Promise.all(CLI_DEFS.map(detectOne));
  }
  return detectCache;
}

/**
 * 以非交互模式运行 CLI，返回 stdout（已 trim）。
 * 优先用检测到的 .exe 完整路径直启（prompt 作 argv，无 shell 转义问题）；
 * 只有 .cmd 包装时回退 shell + stdin（claude 支持管道输入 prompt；
 * kimi 官方安装为原生 exe，正常不会走到回退路径）。
 */
export async function runCliPrompt(
  cliId: "kimi" | "claude",
  prompt: string,
  timeoutMs = 180_000,
): Promise<string> {
  const def = CLI_DEFS.find((d) => d.id === cliId);
  if (!def) throw new Error(`未知 CLI: ${cliId}`);
  const clis = await detectClis();
  const exe = clis.find((c) => c.id === cliId && c.available)?.path;
  if (exe && /\.exe$/i.test(exe)) {
    const out = await execOnce(exe, [...def.runArgs, prompt], null, timeoutMs, false);
    return out.trim();
  }
  const out = await execOnce(def.command, def.runArgs, prompt, timeoutMs);
  return out.trim();
}

/** 选择可用 CLI；显式指定时严格匹配，不静默降级 */
export async function pickCli(preferred?: string): Promise<AiCliInfo | null> {
  const clis = await detectClis();
  if (preferred) {
    return clis.find((c) => c.id === preferred && c.available) ?? null;
  }
  return clis.find((c) => c.available) ?? null;
}
