"use client";
import { useUrlNumber } from "@/lib/useUrlTab";
import { cn } from "@/lib/utils";

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bot, User, Send, Loader2, RefreshCw, Power, ArrowLeft, MessageSquare } from 'lucide-react';
import { useTheme } from "@/components/ThemeProvider";
import { toast } from 'sonner';
import { Pagination } from "@/components/ui/Pagination";
import { parseChatMarkdown } from "@/lib/render-chat-markdown";
import { UserAvatar } from "@/components/ui/UserAvatar";

type ChatSession = {
  id: number;
  sessionId: string;
  name: string;
  email: string;
  image?: string | null;
  lastActiveAt: string;
  messages: ChatMessage[];
};

type ChatMessage = {
  id: number;
  role: string;
  content: string;
  isAdmin: boolean;
  createdAt: string;
};

export default function AdminLiveChat() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const fetchStatus = async () => {
    try {
      const res = await fetch('/api/admin/live-chat/status');
      if (res.ok) {
        const data = await res.json();
        setStatus(data.status);
      }
    } catch (e) { }
  };

  const fetchSessions = async () => {
    try {
      const res = await fetch('/api/admin/live-chat/sessions');
      if (res.ok) {
        const data = await res.json();
        setSessions(data.sessions);
      }
    } catch (e) { }
  };

  const fetchMessages = async (id: number) => {
    try {
      const res = await fetch(`/api/admin/live-chat/messages?sessionId=${id}`);
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages);
      }
    } catch (e) { }
  };

  const [status, setStatus] = useState<'ONLINE' | 'OFFLINE'>('OFFLINE');
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [replyText, setReplyText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const shouldForceScrollRef = useRef(true);
  const prevLastMsgIdRef = useRef<number | string | null>(null);

  // Pagination for sessions
  const [currentPage, setCurrentPage] = useUrlNumber("currentPage", 1);
  const ITEMS_PER_PAGE = 8;

  // Fetch initial status and sessions
  useEffect(() => {
    fetchStatus();
    fetchSessions();
    const interval = setInterval(fetchSessions, 5000); // Poll for new sessions
    return () => clearInterval(interval);
  }, []);

  // Fetch messages when a session is selected
  useEffect(() => {
    if (selectedSessionId) {
      shouldForceScrollRef.current = true;
      prevLastMsgIdRef.current = null;
      fetchMessages(selectedSessionId);
      const interval = setInterval(() => fetchMessages(selectedSessionId), 3000); // Poll messages
      return () => clearInterval(interval);
    } else {
      setMessages([]);
      prevLastMsgIdRef.current = null;
    }
  }, [selectedSessionId]);

  useEffect(() => {
    if (messages.length === 0) return;
    const lastId = messages[messages.length - 1]?.id ?? null;
    const hasNewMessage = lastId !== prevLastMsgIdRef.current;
    prevLastMsgIdRef.current = lastId;

    const el = messagesContainerRef.current;
    const isNearBottom = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120;

    if (shouldForceScrollRef.current) {
      shouldForceScrollRef.current = false;
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      return;
    }

    if (hasNewMessage && isNearBottom) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);


  const toggleStatus = async () => {
    const newStatus = status === 'ONLINE' ? 'OFFLINE' : 'ONLINE';
    try {
      const res = await fetch('/api/admin/live-chat/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) {
        setStatus(newStatus);
        toast.success(`Admin status is now ${newStatus}`);
      }
    } catch (e) {
      toast.error('Failed to update status');
    }
  };



  const handleSend = async () => {
    if (!replyText.trim() || !selectedSessionId) return;

    const text = replyText;
    setReplyText('');
    setIsSending(true);

    try {
      const res = await fetch('/api/admin/live-chat/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: selectedSessionId, content: text }),
      });
      if (res.ok) {
        shouldForceScrollRef.current = true;
        await fetchMessages(selectedSessionId);
      } else {
        toast.error('Failed to send message');
      }
    } catch (e) {
      toast.error('Network error');
    } finally {
      setIsSending(false);
    }
  };

  const selectedSession = sessions.find(s => s.id === selectedSessionId);

  const totalPages = Math.ceil(sessions.length / ITEMS_PER_PAGE);
  const paginatedSessions = sessions.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.05 } }
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 10 },
    visible: { opacity: 1, y: 0 }
  };

  return (
    <motion.div initial="hidden" animate="visible" variants={containerVariants} className="flex flex-col h-full space-y-6 pb-6">
      <div className="flex flex-col sm:flex-row md:items-end justify-between gap-6 shrink-0">
        <div>
          <h1 className={cn("text-xl sm:text-2xl font-bold mb-2 tracking-tight", isDark ? "text-white" : "text-slate-900")}>Live Chat</h1>
          <p className={cn("text-sm font-medium", isDark ? "text-zinc-400" : "text-slate-500")}>Manage active chat sessions and manually reply to users.</p>
        </div>
        <div className="flex justify-end w-full sm:w-auto shrink-0">
          <button
            onClick={toggleStatus}
            className={cn("h-10 inline-flex items-center justify-center gap-2 px-4 rounded-xl text-xs sm:text-sm font-bold transition-all border whitespace-nowrap cursor-pointer", status === "ONLINE" ? (isDark ? "bg-gradient-to-r from-cyan-500/20 to-cyan-500/20 text-cyan-400 border-cyan-500/50" : "bg-cyan-50 text-cyan-700 border-cyan-200") : (isDark ? "bg-red-500/10 text-red-400 border-red-500/30" : "bg-red-50 text-red-700 border-red-200"))}
          >
            <Power size={16} />
            {status === 'ONLINE' ? 'Admin is ONLINE' : 'Admin is OFFLINE'}
          </button>
        </div>
      </div>

      <motion.div variants={itemVariants} className={cn("flex flex-col md:flex-row flex-1 border rounded-2xl overflow-hidden h-[calc(100vh-220px)] md:h-[calc(100vh-240px)] min-h-[400px]", isDark ? "bg-[#0c0c0e] border-white/[0.08] shadow-md" : "bg-white border-slate-200 shadow-sm")}>
        {/* Sidebar: Sessions */}
        <div className={cn(`md:w-1/3 border-b md:border-b-0 md:border-r flex flex-col ${selectedSessionId ? 'hidden md:flex' : 'flex flex-1'}`, isDark ? "border-white/[0.08]" : "border-slate-200")}>
          <div className={cn("p-4 border-b flex justify-between items-center", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
            <h2 className={cn("font-bold text-xs uppercase tracking-wider", isDark ? "text-zinc-300" : "text-slate-600")}>Active Sessions</h2>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2 custom-scrollbar">
            {sessions.length === 0 ? (
              <div className="text-zinc-500 text-center py-8 text-sm flex flex-col items-center justify-center">
                <MessageSquare className="w-8 h-8 mb-3 opacity-20" />
                No active sessions.
              </div>
            ) : (
              paginatedSessions.map(session => (
                <div
                  key={session.id}
                  onClick={() => setSelectedSessionId(session.id)}
                  className={cn("p-3 rounded-lg cursor-pointer transition-all border", selectedSessionId === session.id ? (isDark ? "bg-cyan-500/10 border-cyan-500/50" : "bg-cyan-50 border-cyan-300") : (isDark ? "bg-[#0a0a0c]/50 border-white/[0.08] hover:border-slate-700" : "bg-white border-slate-200 hover:border-slate-300"))}
                >
                  <div className="flex items-center gap-2.5">
                    <UserAvatar
                      image={session.image}
                      email={session.email}
                      name={session.name}
                      size="sm"
                      isDark={isDark}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start mb-0.5">
                        <span className={cn("font-bold text-sm truncate", isDark ? "text-white" : "text-slate-900")}>{session.name}</span>
                        <span className="text-[11px] text-zinc-500 font-medium shrink-0 ml-1">
                          {new Date(session.lastActiveAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className={cn("text-xs truncate", isDark ? "text-zinc-400" : "text-slate-500")}>
                        {session.email}
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          {totalPages > 1 && (
            <div className={cn("p-3 border-t", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
              <Pagination compact currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
            </div>
          )}
        </div>

        {/* Main Chat Area */}
        <div className={`md:w-2/3 flex flex-col bg-transparent relative ${!selectedSessionId ? 'hidden md:flex' : 'flex flex-1'}`}>
          {selectedSessionId ? (
            <>
              {/* Header */}
              <div className={cn("p-4 border-b flex items-center justify-between shrink-0", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setSelectedSessionId(null)}
                    className={cn("md:hidden p-2 rounded-lg border", isDark ? "text-slate-400 border-white/[0.08] hover:text-white" : "text-slate-500 border-slate-200 hover:text-slate-900")}
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <UserAvatar
                    image={selectedSession?.image}
                    email={selectedSession?.email}
                    name={selectedSession?.name}
                    size="md"
                    isDark={isDark}
                  />
                  <div>
                    <h3 className={cn("font-bold text-sm", isDark ? "text-white" : "text-slate-900")}>{selectedSession?.name}</h3>
                    <p className={cn("text-xs font-medium", isDark ? "text-cyan-400" : "text-cyan-700")}>{selectedSession?.email}</p>
                  </div>
                </div>
                <button
                  onClick={() => fetchMessages(selectedSessionId)}
                  className={cn("p-2 hover:bg-cyan-500/10 rounded-lg transition-colors border border-transparent hover:border-cyan-500/20", isDark ? "text-cyan-400" : "text-cyan-700")}
                >
                  <RefreshCw size={16} />
                </button>
              </div>

              {/* Messages */}
              <div ref={messagesContainerRef} className={cn("flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar", isDark ? "bg-[#0a0a0c]/40" : "bg-slate-50/50")}>
                {messages.map(msg => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={cn("max-w-[85%] sm:max-w-[75%] p-3 text-sm leading-relaxed", msg.role === "user" ? (isDark ? "bg-cyan-500/10 border border-cyan-500/20 text-white rounded-2xl rounded-tr-sm" : "bg-cyan-600 border border-cyan-700 !text-white rounded-2xl rounded-tr-sm shadow-xs") : msg.isAdmin ? (isDark ? "bg-gradient-to-br from-cyan-600/30 to-cyan-600/30 border border-cyan-500/40 text-cyan-50 rounded-2xl rounded-tl-sm" : "bg-white border border-slate-300 text-slate-900 rounded-2xl rounded-tl-sm shadow-2xs") : (isDark ? "bg-[#0c0c0e] border border-white/[0.08] text-zinc-300 rounded-2xl rounded-tl-sm" : "bg-slate-100 border border-slate-200 text-slate-900 rounded-2xl rounded-tl-sm"))}
                    >
                      {msg.role !== 'user' && (
                        <div className={cn("text-[10px] font-bold mb-1.5 uppercase tracking-wider flex items-center gap-1.5", isDark ? "text-zinc-400" : msg.isAdmin ? "text-cyan-700" : "text-slate-600")}>
                          {msg.isAdmin ? (
                            <><User size={10} /> Admin Reply</>
                          ) : (
                            <><Bot size={10} /> AI Agent</>
                          )}
                        </div>
                      )}
                      {msg.role === 'user' ? (
                        <div className={cn("whitespace-pre-wrap break-words", !isDark && "!text-white")}>{msg.content}</div>
                      ) : (
                        <div
                          className={cn(
                            "prose prose-sm max-w-none min-w-0 break-words leading-relaxed [&>p]:mb-2 [&>p:last-child]:mb-0 [&>ul]:my-2 [&>ul]:list-disc [&>ul]:pl-4 [&>ol]:my-2 [&>ol]:list-decimal [&>ol]:pl-4",
                            isDark
                              ? "prose-invert text-zinc-200"
                              : "prose-slate text-slate-900 [&_p]:text-slate-900 [&_li]:text-slate-900 [&_strong]:text-slate-950 [&_code]:text-cyan-800 [&_code]:bg-cyan-50 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded"
                          )}
                          dangerouslySetInnerHTML={{ __html: parseChatMarkdown(msg.content) }}
                        />
                      )}
                    </div>
                  </div>
                ))}
                <div ref={messagesEndRef} />
              </div>

              {/* Input */}
              <div className={cn("p-4 border-t shrink-0", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                {status === 'OFFLINE' && (
                  <div className="text-xs text-amber-500/90 font-medium mb-3 px-1 flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                    You are offline. Taking over from AI requires ONLINE status.
                  </div>
                )}
                <div className="flex items-end gap-2">
                  <textarea
                    rows={1}
                    value={replyText}
                    style={!replyText ? { height: 'auto' } : undefined}
                    onChange={(e) => {
                      setReplyText(e.target.value);
                      e.target.style.height = 'auto';
                      e.target.style.height = `${Math.min(e.target.scrollHeight, 144)}px`;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder={status === 'ONLINE' ? 'Type your manual reply here... (Shift+Enter for new line)' : 'Go ONLINE to take over chat...'}
                    disabled={status === 'OFFLINE'}
                    className={cn("flex-1 border rounded-xl px-3.5 py-2.5 text-sm resize-none overflow-y-auto max-h-36 leading-relaxed focus:outline-none focus:border-cyan-500 disabled:opacity-50 transition-all", isDark ? "bg-[#0c0c0e] border-white/[0.08] text-white placeholder:text-zinc-500" : "bg-white border-slate-200 text-slate-900 placeholder:text-slate-500")}
                  />
                  <button
                    onClick={handleSend}
                    disabled={isSending || !replyText.trim() || status === 'OFFLINE'}
                    className="p-3 rounded-lg bg-cyan-400 hover:bg-cyan-300 active:bg-cyan-500 text-slate-950 shadow-sm transition-all disabled:opacity-50 flex items-center justify-center min-w-[50px]"
                  >
                    {isSending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className={cn("flex-1 flex flex-col items-center justify-center /30 p-6 text-center", isDark ? "text-cyan-500" : "text-cyan-700")}>
              <div className={cn("w-16 h-16 rounded-full flex items-center justify-center mb-4 border", isDark ? "bg-[#0a0a0c] border-white/[0.08]" : "bg-slate-50 border-slate-200")}>
                <MessageSquare size={24} className={cn("opacity-50", isDark ? "text-cyan-400" : "text-cyan-700")} />
              </div>
              <h3 className={cn("font-bold mb-1", isDark ? "text-white" : "text-slate-900")}>Live Chat Hub</h3>
              <p className="text-zinc-500 text-sm max-w-xs">Select a session from the sidebar to view history or take over the conversation.</p>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
