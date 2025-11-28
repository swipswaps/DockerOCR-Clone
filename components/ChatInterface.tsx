import React, { useState, useRef, useEffect } from 'react';
import { Send, Bot, User, Sparkles } from 'lucide-react';
import { ChatMessage } from '../types';

interface ChatInterfaceProps {
  messages: ChatMessage[];
  onSendMessage: (message: string) => void;
  isProcessing: boolean;
  disabled: boolean;
}

export const ChatInterface: React.FC<ChatInterfaceProps> = ({ 
  messages, 
  onSendMessage, 
  isProcessing,
  disabled 
}) => {
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (input.trim() && !isProcessing && !disabled) {
      onSendMessage(input.trim());
      setInput('');
    }
  };

  return (
    <div className="flex flex-col h-[400px] lg:h-full bg-slate-800 rounded-xl overflow-hidden border border-slate-700 shadow-xl">
      <div className="flex items-center p-3 border-b border-slate-700 bg-slate-900/50">
        <Sparkles size={16} className="text-purple-400 mr-2" />
        <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">Ask Your Document</span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-900/30" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="text-center text-slate-500 mt-8 text-sm">
            <p>Need specific info?</p>
            <p>Ask me about dates, totals, names, or summaries.</p>
          </div>
        )}
        
        {messages.map((msg, idx) => (
          <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div 
              className={`max-w-[85%] rounded-lg p-3 text-sm ${
                msg.role === 'user' 
                  ? 'bg-blue-600 text-white rounded-br-none' 
                  : 'bg-slate-700 text-slate-200 rounded-bl-none'
              } ${msg.isError ? 'bg-red-500/20 border border-red-500/50 text-red-200' : ''}`}
            >
              <div className="flex items-center gap-2 mb-1 opacity-70 text-xs">
                 {msg.role === 'user' ? <User size={10} /> : <Bot size={10} />}
                 <span className="capitalize">{msg.role}</span>
              </div>
              <div className="whitespace-pre-wrap">{msg.text}</div>
            </div>
          </div>
        ))}
        {isProcessing && (
          <div className="flex justify-start">
            <div className="bg-slate-700/50 rounded-lg p-3 rounded-bl-none flex items-center space-x-2">
              <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" />
              <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce delay-75" />
              <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce delay-150" />
            </div>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="p-3 border-t border-slate-700 bg-slate-800">
        <div className="relative">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={disabled ? "Upload a document to start chatting" : "Ask a question..."}
            disabled={disabled || isProcessing}
            className="w-full bg-slate-900 text-slate-200 pl-4 pr-10 py-3 rounded-lg border border-slate-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all outline-none text-sm disabled:opacity-50 disabled:cursor-not-allowed"
          />
          <button
            type="submit"
            disabled={!input.trim() || isProcessing || disabled}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-blue-500 hover:bg-blue-500/10 rounded-md transition-colors disabled:text-slate-600 disabled:hover:bg-transparent"
          >
            <Send size={18} />
          </button>
        </div>
      </form>
    </div>
  );
};