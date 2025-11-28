import React, { useEffect, useRef } from 'react';
import { Terminal as TerminalIcon, Activity, AlertCircle, CheckCircle, Clock } from 'lucide-react';
import { LogEntry, DockerHealth } from '../types';

interface TerminalProps {
  logs: LogEntry[];
  health: DockerHealth;
}

export const Terminal: React.FC<TerminalProps> = ({ logs, health }) => {
  const endRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom on new logs
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  const getStatusColor = (status: DockerHealth['status']) => {
    switch (status) {
      case 'healthy': return 'text-green-400';
      case 'unhealthy': return 'text-red-400';
      default: return 'text-yellow-400';
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-950 border-t border-slate-800 font-mono text-xs">
      {/* Terminal Header / Status Bar */}
      <div className="flex items-center justify-between px-3 py-2 bg-slate-900 border-b border-slate-800 select-none">
        <div className="flex items-center space-x-2">
          <TerminalIcon size={14} className="text-slate-400" />
          <span className="font-semibold text-slate-300">SYSTEM LOGS</span>
        </div>
        
        {/* Docker Health Indicator */}
        <div className="flex items-center space-x-2 bg-slate-800 px-2 py-1 rounded">
          <Activity size={12} className={getStatusColor(health.status)} />
          <span className={`uppercase font-bold ${getStatusColor(health.status)}`}>
            DOCKER: {health.status === 'checking' ? 'CONNECTING...' : health.status.toUpperCase()}
          </span>
        </div>
      </div>

      {/* Log Output Area */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1.5 scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-slate-900">
        {logs.length === 0 && (
          <div className="text-slate-600 italic">Waiting for system events...</div>
        )}
        
        {logs.map((log, idx) => (
          <div key={idx} className="flex space-x-3 hover:bg-slate-900/50 p-0.5 rounded">
            <span className="text-slate-500 min-w-[70px]">{log.timestamp}</span>
            <div className="flex-1 break-all">
              {log.level === 'info' && <span className="text-blue-400 mr-2">[INFO]</span>}
              {log.level === 'warn' && <span className="text-yellow-400 mr-2">[WARN]</span>}
              {log.level === 'error' && <span className="text-red-400 mr-2">[ERR]</span>}
              {log.level === 'success' && <span className="text-green-400 mr-2">[OK]</span>}
              <span className="text-slate-300">{log.message}</span>
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </div>
  );
};