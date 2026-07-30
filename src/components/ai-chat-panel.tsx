"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, SendHorizonal, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AiCliInfo } from "@/lib/ai-protocol";
import {
  buildAiContextExisting,
  executeAiActions,
  fetchAiStatus,
  sendAiChat,
} from "@/lib/ai-actions";
import { cn } from "@/lib/utils";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** 附加反馈行：动作执行结果、geocode 失败提示等 */
  meta?: string[];
}

/** AI 聊天面板：提问 → 服务端 CLI 调用 → 展示回答并执行地图动作 */
export function AiChatPanel() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  /** null = 状态尚未加载完成 */
  const [clis, setClis] = useState<AiCliInfo[] | null>(null);
  const [cli, setCli] = useState<string>("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const availableClis = (clis ?? []).filter((c) => c.available);
  const cliReady = availableClis.length > 0;

  useEffect(() => {
    let cancelled = false;
    fetchAiStatus()
      .then((res) => {
        if (cancelled) return;
        setClis(res.clis);
        const first = res.clis.find((c) => c.available);
        if (first) setCli(first.id);
      })
      .catch(() => {
        if (!cancelled) setClis([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 新消息时滚到底部
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  async function handleSend() {
    const question = input.trim();
    if (!question || sending || !cliReady) return;
    setInput("");
    setSending(true);
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", text: question },
    ]);
    try {
      const existing = await buildAiContextExisting();
      const res = await sendAiChat({
        question,
        cli: cli as "kimi" | "claude",
        context: existing.length ? { existing } : undefined,
      });
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            text: `出错了：${res.error ?? "未知错误"}`,
          },
        ]);
        return;
      }

      const meta: string[] = [];
      if (res.actions.length > 0) {
        const { done, failed } = await executeAiActions(res.actions);
        const markCount = res.actions.filter(
          (a) => a.action === "addNote" || a.action === "addPin",
        ).length;
        if (failed.length === 0 && markCount > 0) {
          meta.push(`已在地图上标注 ${markCount} 个地点（玫红色为 AI 标注）`);
        } else if (done > 0) {
          meta.push(`已执行 ${done}/${res.actions.length} 个地图动作`);
        }
        for (const f of failed) meta.push(`执行失败：${f}`);
      }
      if (res.geocodeFailures?.length) {
        meta.push(`以下地点没能定位：${res.geocodeFailures.join("、")}`);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: res.answer,
          meta: meta.length ? meta : undefined,
        },
      ]);
    } catch (e) {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: `请求失败：${e instanceof Error ? e.message : String(e)}`,
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* CLI 选择器 */}
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Sparkles className="size-4 shrink-0 text-muted-foreground" />
        {clis === null ? (
          <span className="text-xs text-muted-foreground">正在检测 AI CLI…</span>
        ) : cliReady ? (
          <select
            value={cli}
            onChange={(e) => setCli(e.target.value)}
            disabled={sending}
            className="h-7 flex-1 rounded-md border border-input bg-transparent px-2 text-xs outline-none focus-visible:border-ring disabled:opacity-50 dark:bg-input/30"
          >
            {availableClis.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.version ? `（${c.version}）` : ""}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-xs text-muted-foreground">
            未检测到 kimi / claude CLI
          </span>
        )}
      </div>

      {/* 消息列表 */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {messages.length === 0 && !sending && (
          <p className="text-xs leading-relaxed text-muted-foreground">
            问我旅行相关的问题，比如「北京两日游推荐哪些景点」，我会把推荐的地点直接标注到地图上。
          </p>
        )}
        <div className="flex flex-col gap-3">
          {messages.map((m) => (
            <div
              key={m.id}
              className={cn(
                "max-w-[90%] rounded-lg px-3 py-2 text-sm",
                m.role === "user"
                  ? "self-end bg-primary text-primary-foreground"
                  : "self-start bg-muted",
              )}
            >
              <div className="whitespace-pre-wrap">{m.text}</div>
              {m.meta && (
                <div className="mt-1.5 flex flex-col gap-0.5 border-t border-foreground/10 pt-1.5">
                  {m.meta.map((line, i) => (
                    <span key={i} className="text-xs text-muted-foreground">
                      {line}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
          {sending && (
            <div className="flex items-center gap-2 self-start rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              思考中…（可能需要 1–3 分钟）
            </div>
          )}
        </div>
      </div>

      {/* 输入区 */}
      <div className="flex items-end gap-2 border-t p-3">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder={cliReady ? "输入问题，Enter 发送…" : "未检测到可用 CLI，无法提问"}
          disabled={!cliReady || sending}
          rows={2}
          className="min-h-9 flex-1 resize-none rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30"
        />
        <Button
          size="icon"
          onClick={handleSend}
          disabled={!cliReady || sending || !input.trim()}
          title="发送"
        >
          {sending ? (
            <Loader2 className="animate-spin" />
          ) : (
            <SendHorizonal />
          )}
        </Button>
      </div>
    </div>
  );
}
