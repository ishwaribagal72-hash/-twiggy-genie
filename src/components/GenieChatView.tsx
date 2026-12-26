import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Mic, MicOff, Send, ShieldAlert, Trash2, XCircle } from 'lucide-react';
import { api, ApiError } from '../api';
import type { ChatMessage, OrderRecord, ToolTraceEntry, UserProfile } from '../types';

interface GenieChatViewProps {
  user: UserProfile;
  initialPrompt?: string;
  onConsumeInitialPrompt: () => void;
  onCartUpdated: () => void;
  onOrderPlaced: (order: OrderRecord) => void;
  onSelectRestaurant: (id: string) => void;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

const SUGGESTED_PROMPTS = [
  'Order something spicy under ₹300 that arrives in 30 minutes, no peanuts.',
  'Yaar kuch teekha veg khana chahiye 300 ke andar.',
  'Show my cart.',
  'Where is my order?',
];

export function GenieChatView({
  user,
  initialPrompt,
  onConsumeInitialPrompt,
  onCartUpdated,
  onOrderPlaced,
  onSelectRestaurant,
  onToast,
}: GenieChatViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [liveTraces, setLiveTraces] = useState<ToolTraceEntry[]>([]);
  const [liveText, setLiveText] = useState('');
  const [listening, setListening] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [highValueChecked, setHighValueChecked] = useState<Record<string, boolean>>({});
  const endRef = useRef<HTMLDivElement>(null);
  const autoSentRef = useRef(false);

  useEffect(() => {
    api
      .getChatHistory()
      .then((res) => setMessages(res.messages))
      .catch(() => {});
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveTraces, liveText]);

  const sendMessage = async (textOverride?: string) => {
    const prompt = (textOverride ?? input).trim();
    if (!prompt || streaming) return;

    setInput('');
    setStreaming(true);
    setLiveTraces([]);
    setLiveText('');

    const userMsg: ChatMessage = {
      id: `local_${Date.now()}`,
      role: 'user',
      content: prompt,
      toolTraces: [],
    };
    setMessages((prev) => [...prev, userMsg]);

    let collectedTraces: ToolTraceEntry[] = [];
    let accumulatedText = '';
    let latestPayload = {};

    await api.sendChatStream(prompt, {
      onTrace: (trace) => {
        const existingIdx = collectedTraces.findIndex((t) => t.id === trace.id);
        if (existingIdx >= 0) {
          collectedTraces = collectedTraces.map((t) => (t.id === trace.id ? trace : t));
        } else {
          collectedTraces = [...collectedTraces, trace];
        }
        setLiveTraces([...collectedTraces]);
      },
      onDelta: (chunk) => {
        accumulatedText += chunk;
        setLiveText(accumulatedText);
      },
      onPayload: (payload) => {
        latestPayload = payload;
        if (payload.cart) onCartUpdated();
      },
      onDone: (done) => {
        setMessages((prev) => [
          ...prev,
          {
            id: `asst_${Date.now()}`,
            role: 'assistant',
            content: done.reply,
            toolTraces: done.toolTraces,
            payload: done.payload,
          },
        ]);
        setLiveTraces([]);
        setLiveText('');
        setStreaming(false);
        onCartUpdated();
        if (done.payload?.order) {
          onOrderPlaced(done.payload.order);
        }
      },
      onError: (errMsg) => {
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            content: errMsg,
            toolTraces: collectedTraces,
          },
        ]);
        setLiveTraces([]);
        setLiveText('');
        setStreaming(false);
        onToast(errMsg, 'error');
      },
    });
  };

  useEffect(() => {
    if (initialPrompt && !autoSentRef.current) {
      autoSentRef.current = true;
      onConsumeInitialPrompt();
      sendMessage(initialPrompt);
    }
  }, [initialPrompt]);

  const handleClear = async () => {
    await api.clearChatHistory();
    setMessages([]);
    setLiveTraces([]);
    setLiveText('');
  };

  const handleQuickAdd = async (dishId: string, dishName: string) => {
    try {
      await api.addToCart(dishId, 1);
      onCartUpdated();
      onToast(`Added ${dishName} (${dishId}) to cart.`);
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not add dish.', 'error');
    }
  };

  const handleInlineConfirm = async (confirmationId: string, requiresHighValue: boolean) => {
    const approved = Boolean(highValueChecked[confirmationId]);
    if (requiresHighValue && !approved) {
      onToast('Please confirm approval for orders above ₹2,000.', 'error');
      return;
    }
    setConfirmBusy(true);
    try {
      const res = await api.placeOrder(confirmationId, approved);
      onCartUpdated();
      onOrderPlaced(res.order);
      onToast(`Order ${res.order.id} placed.`);
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Order confirmation failed.', 'error');
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleVoiceInput = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
      };
    };
    const Recognition = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Recognition) {
      onToast('Voice input is not supported in this browser.', 'error');
      return;
    }
    const rec = new Recognition();
    rec.lang = 'en-IN';
    setListening(true);
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript || '';
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.start();
  };

  return (
    <div className="mx-auto flex h-[calc(100vh-4.2rem)] max-w-5xl flex-col px-5 py-6 sm:px-8">
      <div className="flex items-center justify-between border-b border-[#e7e5e4] pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#1c1917]">Genie AI Assistant</h1>
          <p className="text-xs text-[#57534e] tabular-nums">
            {user.city} · {user.diet} · Budget ₹{user.budget}
            {user.allergens.length > 0 ? ` · No ${user.allergens.join(', ')}` : ''}
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e7e5e4] bg-white px-3 py-1.5 text-xs font-medium text-[#57534e] hover:text-[#1c1917] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear chat
          </button>
        )}
      </div>

      {/* Transcript area */}
      <div className="flex-1 overflow-y-auto py-6 space-y-6">
        {messages.length === 0 && !streaming && (
          <div className="mx-auto max-w-xl py-8 text-center">
            <h2 className="font-display text-2xl font-bold text-[#1c1917]">
              What are you craving today?
            </h2>
            <p className="mt-2 text-sm text-[#57534e]">
              Genie searches live menus, enforces your dietary and allergen rules in backend code, and always asks for confirmation before placing an order.
            </p>
            <div className="mt-6 flex flex-col gap-2.5 text-left">
              {SUGGESTED_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => sendMessage(p)}
                  className="rounded-xl border border-[#e7e5e4] bg-white px-4 py-3 text-sm text-[#1c1917] hover:border-[#e25429] cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
            {msg.role === 'user' ? (
              <div className="max-w-[82%] rounded-2xl bg-[#1c1917] px-4 py-3 text-sm text-white">
                {msg.content}
              </div>
            ) : (
              <div className="w-full max-w-3xl space-y-3">
                {msg.toolTraces.length > 0 && (
                  <ToolTraceList traces={msg.toolTraces} />
                )}

                <div className="rounded-2xl border border-[#e7e5e4] bg-white px-5 py-4 text-sm leading-relaxed text-[#1c1917] whitespace-pre-wrap">
                  {msg.content}
                </div>

                {/* Inline restaurant cards */}
                {msg.payload?.restaurants && msg.payload.restaurants.length > 0 && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {msg.payload.restaurants.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => onSelectRestaurant(r.id)}
                        className="rounded-xl border border-[#e7e5e4] bg-white p-3.5 text-left hover:border-[#1c1917] cursor-pointer"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-semibold text-[#1c1917] truncate">{r.name}</span>
                          <span className="font-mono text-xs text-[#78716c]">{r.id}</span>
                        </div>
                        <div className="mt-1 text-xs text-[#57534e] tabular-nums">
                          {r.cuisine} · {r.rating.toFixed(1)} · {r.eta_minutes}m ETA
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {/* Inline dish cards */}
                {msg.payload?.dishes && msg.payload.dishes.length > 0 && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {msg.payload.dishes.slice(0, 4).map((d) => (
                      <div key={d.id} className="flex items-center justify-between gap-3 rounded-xl border border-[#e7e5e4] bg-white p-3.5">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#1c1917] truncate">{d.name}</div>
                          <div className="mt-0.5 text-xs text-[#57534e] tabular-nums">
                            <span className="font-mono">{d.id}</span> · ₹{d.price} · {d.spice_level.replace('_', ' ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleQuickAdd(d.id, d.name)}
                          className="rounded-lg bg-[#e25429] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#c9441c] cursor-pointer shrink-0"
                        >
                          Add
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Inline order preview & confirm action */}
                {msg.payload?.preview && (
                  <div className="rounded-xl border border-[#e7e5e4] bg-[#faf9f6] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-[#1c1917]">Order preview</span>
                      <span className="text-sm font-bold tabular-nums text-[#1c1917]">
                        ₹{msg.payload.preview.cart.grand_total}
                      </span>
                    </div>
                    <div className="text-xs text-[#57534e]">
                      {msg.payload.preview.cart.items.map((i) => `${i.quantity}x ${i.dish_name}`).join(', ')}
                    </div>
                    {msg.payload.preview.requires_high_value_approval && (
                      <label className="flex items-start gap-2 rounded-lg bg-[#fffbeb] p-2.5 text-xs text-[#92400e] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(highValueChecked[msg.payload.preview.confirmation_id])}
                          onChange={(e) =>
                            setHighValueChecked((prev) => ({
                              ...prev,
                              [msg.payload!.preview!.confirmation_id]: e.target.checked,
                            }))
                          }
                          className="mt-0.5 accent-[#e25429]"
                        />
                        <span>Approve high-value order exceeding ₹2,000.</span>
                      </label>
                    )}
                    <button
                      type="button"
                      disabled={confirmBusy}
                      onClick={() =>
                        handleInlineConfirm(
                          msg.payload!.preview!.confirmation_id,
                          msg.payload!.preview!.requires_high_value_approval
                        )
                      }
                      className="rounded-lg bg-[#e25429] px-4 py-2 text-xs font-medium text-white hover:bg-[#c9441c] cursor-pointer disabled:opacity-50"
                    >
                      {confirmBusy ? 'Placing...' : 'Confirm & place order'}
                    </button>
                  </div>
                )}

                {/* Inline order tracking summary */}
                {msg.payload?.order && (
                  <div className="rounded-xl border border-[#e7e5e4] bg-[#f0fdf4] p-4 text-xs text-[#166534]">
                    <div className="font-semibold">
                      Order {msg.payload.order.id} · {msg.payload.order.status.replace(/_/g, ' ')}
                    </div>
                    <div className="mt-1 tabular-nums">
                      {msg.payload.order.restaurant_name} · ₹{msg.payload.order.total} · ETA {msg.payload.order.estimated_delivery_minutes} min
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

        {/* Live streaming turn */}
        {streaming && (
          <div className="w-full max-w-3xl space-y-3">
            {liveTraces.length > 0 && <ToolTraceList traces={liveTraces} />}
            <div className="rounded-2xl border border-[#e7e5e4] bg-white px-5 py-4 text-sm leading-relaxed text-[#1c1917] whitespace-pre-wrap">
              {liveText || (
                <span className="inline-flex items-center gap-2 text-[#57534e]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#e25429]" />
                  Thinking with your dietary profile...
                </span>
              )}
            </div>
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Input composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="flex items-center gap-2 rounded-xl border border-[#e7e5e4] bg-white p-2 focus-within:border-[#e25429]"
      >
        <button
          type="button"
          onClick={handleVoiceInput}
          className={`rounded-lg p-2.5 cursor-pointer ${
            listening ? 'bg-[#fdf1ec] text-[#e25429]' : 'text-[#57534e] hover:bg-[#f4f2ed]'
          }`}
          aria-label="Voice input"
          title="Voice input"
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={streaming}
          placeholder='Ask in English or Hinglish — e.g. "Make it two" or "Find something cheaper"'
          className="flex-1 bg-transparent py-2 text-sm text-[#1c1917] placeholder:text-[#78716c] focus:outline-none"
        />
        <button
          type="submit"
          disabled={streaming || !input.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#e25429] px-4 py-2 text-sm font-medium text-white hover:bg-[#c9441c] cursor-pointer disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          Send
        </button>
      </form>
    </div>
  );
}

function ToolTraceList({ traces }: { traces: ToolTraceEntry[] }) {
  return (
    <div className="space-y-1.5 rounded-xl bg-[#f4f2ed] px-4 py-3 text-xs">
      {traces.map((t) => (
        <div key={t.id} className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 text-[#1c1917]">
            {t.status === 'running' && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#e25429]" />}
            {t.status === 'success' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#166534]" />}
            {t.status === 'blocked' && <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#92400e]" />}
            {t.status === 'error' && <XCircle className="h-3.5 w-3.5 shrink-0 text-[#991b1b]" />}
            <span className="font-medium">{t.label}</span>
            {t.summary && <span className="text-[#57534e]">— {t.summary}</span>}
          </div>
          {t.durationMs !== undefined && (
            <span className="font-mono text-[11px] text-[#78716c] tabular-nums shrink-0">{t.durationMs}ms</span>
          )}
        </div>
      ))}
    </div>
  );
}
