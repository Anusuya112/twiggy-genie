import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import type {
  BillSummary,
  Cart,
  ContextualMeta,
  Order,
  OrderPreview,
  PublicUser,
  ToolCallTrace,
  UsualItem,
} from '../lib/types.ts';
import { HERO_IMAGE } from '../lib/images.ts';
import { streamGenieChat } from '../lib/api.ts';
import { CartPanel } from './CartPanel.tsx';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'status';
  text: string;
  streaming?: boolean;
  error?: boolean;
  traces?: ToolCallTrace[];
  preview?: OrderPreview | null;
  order?: Order | null;
}

interface GenieChatProps {
  token: string | null;
  user: PublicUser | null;
  cart: Cart | null;
  bill: BillSummary | null;
  meta: ContextualMeta | null;
  usuals: UsualItem[];
  liveOrderEvents: Order[];
  onCartUpdated: (cart: Cart, bill: BillSummary) => void;
  onOrderPlaced: (order: Order) => void;
  onOpenProfile: () => void;
  onQuickAddDish: (dishId: string) => Promise<void>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function GenieChat({
  token,
  user,
  cart,
  bill,
  usuals,
  liveOrderEvents,
  onCartUpdated,
  onOrderPlaced,
  onOpenProfile,
  onQuickAddDish,
}: GenieChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const seenStatusRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  // G3: push live SSE order updates right into the chat timeline
  useEffect(() => {
    for (const ord of liveOrderEvents) {
      const key = `${ord.order_id}_${ord.status}`;
      if (seenStatusRef.current.has(key)) continue;
      seenStatusRef.current.add(key);
      if (ord.status === 'PLACED') continue; // already announced inline
      setMessages((prev) => [
        ...prev,
        {
          id: `sse_${key}`,
          role: 'status',
          text: `Order ${ord.order_id} · ${ord.restaurant_name} is now ${ord.status.replace(/_/g, ' ')}.`,
          order: ord,
        },
      ]);
    }
  }, [liveOrderEvents]);

  const speakText = (text: string) => {
    if (!ttsEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text.replace(/[#*_`]/g, '').slice(0, 320));
      utter.lang = 'en-IN';
      utter.rate = 1.02;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore speech errors
    }
  };

  const toggleVoice = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      setMessages((prev) => [
        ...prev,
        {
          id: `sys_${Date.now()}`,
          role: 'assistant',
          text: 'Voice input is not supported in this browser. Try Chrome or Edge, or type your request below.',
          error: true,
        },
      ]);
      return;
    }
    const rec = new Rec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript ?? '';
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || !token || sending) return;

    const userMsgId = `u_${Date.now()}`;
    const assistantMsgId = `a_${Date.now() + 1}`;
    setInput('');
    setSending(true);

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: 'user', text },
      { id: assistantMsgId, role: 'assistant', text: '', streaming: true, traces: [] },
    ]);

    const localTraces: ToolCallTrace[] = [];

    await streamGenieChat(token, text, {
      onTextDelta: (delta) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, text: m.text + delta } : m))
        );
      },
      onToolStart: (data) => {
        localTraces.push({
          id: data.id,
          tool: data.tool,
          args: data.args,
          result: null,
          guardrail_status: 'PASS',
          duration_ms: 0,
          timestamp: new Date().toISOString(),
        });
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, traces: [...localTraces] } : m))
        );
      },
      onToolResult: (data) => {
        const res = data as unknown as ToolCallTrace;
        const idx = localTraces.findIndex((t) => t.id === res.id);
        if (idx >= 0) localTraces[idx] = res;
        else localTraces.push(res);
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, traces: [...localTraces] } : m))
        );
      },
      onCartUpdate: (data) => {
        if (data.cart && data.bill) {
          onCartUpdated(data.cart as Cart, data.bill as BillSummary);
        }
      },
      onPreviewReady: (data) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, preview: data as unknown as OrderPreview } : m
          )
        );
      },
      onOrderPlaced: (data) => {
        const ord = data as unknown as Order;
        onOrderPlaced(ord);
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, order: ord } : m))
        );
      },
      onDone: (data) => {
        const finalText = String(data.text ?? '');
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, streaming: false, text: m.text || finalText } : m
          )
        );
        if (finalText) speakText(finalText);
        setSending(false);
      },
      onError: (errMsg) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, streaming: false, error: true, text: errMsg }
              : m
          )
        );
        setSending(false);
      },
    });
  };

  const handleReset = async () => {
    if (!token) return;
    await fetch('/api/genie/reset', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
    setMessages([]);
    setExpandedTraces({});
  };

  const renderGuardrailColor = (status: ToolCallTrace['guardrail_status']) => {
    if (status === 'BLOCKED') return 'text-[#C81E1E]';
    if (status === 'CONFIRM_REQUIRED') return 'text-[#B45309]';
    if (status === 'SANITIZED') return 'text-[#1D4ED8]';
    return 'text-[#0E7A46]';
  };

  return (
    <div className="mx-auto grid max-w-[1440px] grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[1fr_360px] lg:px-8">
      {/* Main Conversational Column */}
      <section className="flex min-h-[calc(100vh-120px)] flex-col overflow-hidden rounded-2xl border border-[#E3E0D8] bg-white">
        {/* Compact active guardrail strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E3E0D8] bg-[#FBFBF9] px-5 py-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#525866]">
            <span className="font-semibold text-[#16191D]">Genie Assistant</span>
            <span>·</span>
            <span>{user?.profile.name ?? 'Anusuya'}</span>
            <span>·</span>
            <span>{user?.profile.city ?? 'Madurai'}</span>
            <span>·</span>
            <span className="font-medium text-[#0E7A46]">
              {(user?.profile.diet ?? 'veg').toUpperCase()}
            </span>
            {user && user.profile.allergens.length > 0 && (
              <>
                <span>·</span>
                <span className="font-medium text-[#C81E1E]">
                  No {user.profile.allergens.join(', ').replace(/_/g, ' ')}
                </span>
              </>
            )}
            <span>·</span>
            <span className="font-mono tabular-nums">₹{user?.profile.budget ?? 500} budget</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenProfile}
              className="text-xs font-semibold text-[#D94814] hover:underline"
            >
              Edit profile
            </button>
            <button
              type="button"
              onClick={() => setTtsEnabled((v) => !v)}
              title={ttsEnabled ? 'Mute voice replies' : 'Speak Genie replies'}
              className="rounded-lg p-1.5 text-[#525866] hover:bg-[#EFEDE6] hover:text-[#16191D]"
            >
              {ttsEnabled ? <Volume2 className="h-4 w-4 text-[#D94814]" /> : <VolumeX className="h-4 w-4" />}
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleReset}
                title="Start new conversation"
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#525866] hover:bg-[#EFEDE6] hover:text-[#16191D]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>New</span>
              </button>
            )}
          </div>
        </div>

        {/* Messages / Empty Welcome */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-6">
          {messages.length === 0 ? (
            <div className="mx-auto max-w-2xl space-y-6">
              {/* Clean Editorial Hero Cover */}
              <div className="relative overflow-hidden rounded-2xl bg-[#16191D] shadow-sm">
                <img
                  src={HERO_IMAGE}
                  alt="Indian dining spread with saffron biryani, crisp masala dosa, and paneer tikka"
                  referrerPolicy="no-referrer"
                  className="h-56 w-full object-cover object-center sm:h-64"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#16191D]/90 via-[#16191D]/45 to-transparent" />
                <div className="absolute inset-0 flex items-center px-8 sm:px-10">
                  <h1 className="font-display max-w-sm text-3xl font-bold leading-[1.12] tracking-tight text-white sm:text-4xl lg:text-[42px]">
                    Tell Genie what you crave.
                  </h1>
                </div>
              </div>

              {/* G2: Preference memory quick reorder */}
              {usuals.length > 0 && (
                <div>
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                    Your Usuals
                  </h2>
                  <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {usuals.slice(0, 2).map((u) => (
                      <button
                        key={u.dish_id}
                        type="button"
                        onClick={() => onQuickAddDish(u.dish_id)}
                        className="flex items-center justify-between rounded-xl border border-[#E3E0D8] bg-[#FBFBF9] px-4 py-3 text-left transition-colors hover:border-[#D94814]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#16191D]">{u.dish_name}</p>
                          <p className="truncate text-xs text-[#525866]">
                            {u.restaurant_name} · Ordered {u.order_count}x
                          </p>
                        </div>
                        <span className="ml-3 shrink-0 font-mono text-xs font-semibold tabular-nums text-[#D94814]">
                          + ₹{u.price}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === 'status') {
                return (
                  <div
                    key={msg.id}
                    className="mx-auto flex max-w-xl items-center justify-center gap-2 rounded-xl border border-[#0E7A46]/25 bg-[#0E7A46]/5 px-4 py-2 text-xs font-medium text-[#0E7A46]"
                  >
                    <ShieldCheck className="h-4 w-4 shrink-0" />
                    <span>{msg.text}</span>
                  </div>
                );
              }

              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-[#16191D] px-4 py-2.5 text-sm leading-relaxed text-white">
                      {msg.text}
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="flex flex-col items-start gap-2">
                  {/* G1: Visible expandable tool-call trace */}
                  {msg.traces && msg.traces.length > 0 && (
                    <div className="w-full max-w-[92%] space-y-1.5">
                      {msg.traces.map((tr) => {
                        const isOpen = !!expandedTraces[tr.id];
                        return (
                          <div
                            key={tr.id}
                            className="overflow-hidden rounded-xl border border-[#E3E0D8] bg-[#FBFBF9]"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedTraces((prev) => ({ ...prev, [tr.id]: !prev[tr.id] }))
                              }
                              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[#F3F1EA]"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <Wrench className="h-3.5 w-3.5 shrink-0 text-[#525866]" />
                                <span className="font-mono font-semibold text-[#16191D]">
                                  {tr.tool}
                                </span>
                                {tr.guardrail_note && (
                                  <span className="hidden truncate text-[#525866] sm:inline">
                                    · {tr.guardrail_note}
                                  </span>
                                )}
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className={`font-mono text-[11px] font-semibold ${renderGuardrailColor(tr.guardrail_status)}`}>
                                  {tr.guardrail_status}
                                </span>
                                <span className="font-mono text-[11px] tabular-nums text-[#6B7280]">
                                  {tr.duration_ms}ms
                                </span>
                                {isOpen ? (
                                  <ChevronDown className="h-3.5 w-3.5 text-[#6B7280]" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 text-[#6B7280]" />
                                )}
                              </div>
                            </button>
                            {isOpen && (
                              <div className="grid grid-cols-1 gap-2 border-t border-[#E3E0D8] bg-[#16191D] p-3 font-mono text-[11px] text-[#E5E7EB] sm:grid-cols-2">
                                <div className="min-w-0">
                                  <div className="mb-1 text-[10px] uppercase tracking-wider text-[#9CA3AF]">
                                    Arguments
                                  </div>
                                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all">
                                    {JSON.stringify(tr.args, null, 2)}
                                  </pre>
                                </div>
                                <div className="min-w-0">
                                  <div className="mb-1 text-[10px] uppercase tracking-wider text-[#9CA3AF]">
                                    Result
                                  </div>
                                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all">
                                    {JSON.stringify(tr.result, null, 2).slice(0, 1400)}
                                  </pre>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Assistant message bubble */}
                  <div
                    className={`max-w-[88%] rounded-2xl rounded-tl-sm px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.error
                        ? 'border border-[#C81E1E]/30 bg-[#C81E1E]/5 text-[#9B1C1C]'
                        : 'border border-[#E3E0D8] bg-white text-[#16191D]'
                    }`}
                  >
                    {msg.error && (
                      <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold">
                        <ShieldAlert className="h-4 w-4" />
                        <span>Notice</span>
                      </div>
                    )}
                    {msg.text || (msg.streaming ? 'Checking menus and guardrails...' : '')}
                    {msg.streaming && (
                      <span className="ml-1 inline-block h-3.5 w-1.5 animate-pulse bg-[#D94814] align-middle" />
                    )}
                  </div>

                  {/* Inline order preview quick confirmation */}
                  {msg.preview && !msg.order && (
                    <div className="w-full max-w-[88%] rounded-2xl border border-[#0E7A46]/30 bg-[#0E7A46]/5 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-[#0E7A46]">
                          Order preview ready · {msg.preview.confirmation_id}
                        </div>
                        <div className="font-mono text-sm font-bold tabular-nums text-[#16191D]">
                          ₹{msg.preview.bill.total} · ETA {msg.preview.bill.eta_minutes}m
                        </div>
                      </div>
                      <p className="mt-1 text-xs text-[#525866]">
                        Delivering to <span className="font-medium text-[#16191D]">{msg.preview.delivery_address}</span>
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() =>
                            sendMessage(
                              msg.preview?.requires_high_value_confirm
                                ? `Yes, I explicitly confirm placing this high-value order of ₹${msg.preview.bill.total} (confirmation_id: ${msg.preview.confirmation_id}, confirm_high_value: true).`
                                : `Yes, please place the order now using confirmation_id ${msg.preview?.confirmation_id}.`
                            )
                          }
                          className="rounded-xl bg-[#D94814] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B83B0E] disabled:opacity-50"
                        >
                          {msg.preview.requires_high_value_confirm
                            ? `Confirm high-value order · ₹${msg.preview.bill.total}`
                            : `Yes, place order · ₹${msg.preview.bill.total}`}
                        </button>
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => sendMessage('Cancel for now, let me change my cart.')}
                          className="rounded-xl border border-[#E3E0D8] bg-white px-4 py-2 text-xs font-semibold text-[#525866] hover:text-[#16191D]"
                        >
                          Make a change
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline placed order confirmation */}
                  {msg.order && (
                    <div className="w-full max-w-[88%] rounded-2xl border border-[#0E7A46]/30 bg-white p-4">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#0E7A46]">
                          Order {msg.order.order_id} · {msg.order.status}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-[#16191D]">
                          ₹{msg.order.bill.total}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#525866]">
                        {msg.order.restaurant_name} → {msg.order.delivery_address}
                      </p>
                    </div>
                  )}
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="border-t border-[#E3E0D8] bg-[#FBFBF9] p-3.5"
        >
          <div className="flex items-center gap-2 rounded-2xl border border-[#E3E0D8] bg-white px-3 py-2 focus-within:border-[#16191D]">
            <Sparkles className="h-4 w-4 shrink-0 text-[#D94814]" />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Try "spicy veg under ₹300 in 30 min", "make it two", or Hinglish...'
              disabled={sending || !token}
              className="flex-1 bg-transparent text-sm text-[#16191D] placeholder:text-[#9CA3AF] outline-none"
            />
            <button
              type="button"
              onClick={toggleVoice}
              title={listening ? 'Stop listening' : 'Voice order (Speech-to-Text)'}
              className={`rounded-xl p-2 transition-colors ${
                listening
                  ? 'bg-[#C81E1E] text-white'
                  : 'text-[#525866] hover:bg-[#EFEDE6] hover:text-[#16191D]'
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <button
              type="submit"
              disabled={!input.trim() || sending || !token}
              className="flex h-9 items-center gap-1.5 rounded-xl bg-[#D94814] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#B83B0E] disabled:opacity-45"
            >
              <Send className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>
        </form>
      </section>

      {/* Right Column: Live Persistent Cart */}
      <aside className="hidden h-[calc(100vh-120px)] overflow-hidden rounded-2xl border border-[#E3E0D8] bg-white lg:sticky lg:top-20 lg:block">
        <CartPanel
          token={token}
          cart={cart}
          bill={bill}
          userAddress={user?.profile.address}
          onCartUpdated={onCartUpdated}
          onOrderPlaced={onOrderPlaced}
        />
      </aside>
    </div>
  );
}
