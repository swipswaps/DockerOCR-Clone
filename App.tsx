
import React, { useState, useCallback, useEffect } from 'react';
import { FileText, Github, WifiOff, RefreshCw, Cpu, Server, X, Copy, Check, ChevronRight, Download, Settings, Activity } from 'lucide-react';
import { FileUpload } from './components/FileUpload';
import { DocumentViewer } from './components/DocumentViewer';
import { ExtractionResult } from './components/ExtractionResult';
import { ChatInterface } from './components/ChatInterface';
import { Terminal } from './components/Terminal';
import { checkDockerHealth, processDocumentWithDocker, processDocumentWithTesseract, preprocessImage, rotateDocument, runDiagnostics } from './services/geminiService';
import { getInstallerScript } from './utils/backendScript';
import { LogEntry, ProcessingState, ExtractionMode, DockerHealth, OcrEngine, ChatMessage } from './types';

const App: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [extractedText, setExtractedText] = useState<string>('');
  const [extractionMode, setExtractionMode] = useState<ExtractionMode>('layout');
  const [status, setStatus] = useState<ProcessingState>({ isProcessing: false, progressMessage: '' });
  
  // Docker Health State
  const [dockerHealth, setDockerHealth] = useState<DockerHealth>({ status: 'checking' });
  // Default to docker to encourage backend use
  const [activeEngine, setActiveEngine] = useState<OcrEngine>('docker');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [showSetup, setShowSetup] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeTab, setActiveTab] = useState<'extract' | 'chat'>('extract');

  const addLog = useCallback((message: string, level: LogEntry['level'] = 'info') => {
    const timestamp = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setLogs(prev => [...prev, { timestamp, level, message }]);
  }, []);

  // Poll Docker Health
  const runHealthCheck = useCallback(async () => {
      const isHealthy = await checkDockerHealth(addLog);
      if (isHealthy) {
        if (dockerHealth.status !== 'healthy') {
            setDockerHealth({ status: 'healthy' });
            setActiveEngine('docker');
            addLog('Connected to PaddleOCR Docker Container', 'success');
        }
      } else {
        if (dockerHealth.status !== 'unhealthy') {
            setDockerHealth({ status: 'unhealthy' });
            setActiveEngine('tesseract');
            addLog('Docker unavailable. Offline mode active (Tesseract).', 'warn');
        }
      }
  }, [addLog, dockerHealth.status]);

  useEffect(() => {
    let isMounted = true;
    runHealthCheck(); // Initial check immediately
    const interval = setInterval(runHealthCheck, 5000); 
    return () => {
        isMounted = false;
        clearInterval(interval);
    };
  }, [runHealthCheck]);

  // Initial System Check Log
  useEffect(() => {
    addLog('System initialized. Environment: Browser Client', 'info');
    addLog('Checking for local OCR engine...', 'info');
  }, [addLog]);

  const processFile = async (currentFile: File, mode: ExtractionMode) => {
    setStatus({ isProcessing: true, progressMessage: `Processing with ${activeEngine === 'docker' ? 'PaddleOCR' : 'Tesseract'}...` });
    setExtractedText('');
    addLog(`Starting processing for ${currentFile.name} (${mode} mode) via ${activeEngine}`, 'info');
    
    try {
      const startTime = performance.now();
      let result;
      
      if (activeEngine === 'docker') {
         result = await processDocumentWithDocker(currentFile, mode, addLog);
      } else {
         result = await processDocumentWithTesseract(currentFile, mode, addLog);
      }

      const endTime = performance.now();
      
      setExtractedText(result.text);
      addLog(`Processing complete in ${((endTime - startTime) / 1000).toFixed(2)}s`, 'success');
      if (result.confidence) {
          addLog(`Average Confidence: ${(result.confidence * 100).toFixed(1)}%`, 'info');
      }
      setStatus({ isProcessing: false, progressMessage: '' });
    } catch (error: any) {
      console.error(error);
      const msg = error.message || "Unknown error";
      addLog(`Extraction failed: ${msg}`, 'error');
      setStatus({ isProcessing: false, progressMessage: '' });
      setExtractedText(`Error processing document. Check terminal for details.`);
    }
  };

  const handleFileSelect = async (selectedFile: File) => {
    setFile(selectedFile);
    setImagePreview(URL.createObjectURL(selectedFile));
    setExtractedText('');
    setMessages([]);
    
    setStatus({ isProcessing: true, progressMessage: 'Preprocessing image...' });
    try {
        // Pass activeEngine to avoid Tesseract enhancements for Docker
        const processed = await preprocessImage(selectedFile, activeEngine, addLog);
        setFile(processed); 
        setImagePreview(URL.createObjectURL(processed));
        await processFile(processed, extractionMode);
    } catch (e: any) {
        addLog(`Preprocessing failed: ${e.message}`, 'error');
        setStatus({ isProcessing: false, progressMessage: '' });
        await processFile(selectedFile, extractionMode);
    }
  };

  const handleRotate = async (direction: 'left' | 'right') => {
      if (!file) return;
      const angle = direction === 'left' ? -90 : 90;
      addLog(`Manual rotation ${angle}°`, 'info');
      try {
          setStatus({ isProcessing: true, progressMessage: 'Rotating...' });
          const rotated = await rotateDocument(file, angle);
          setFile(rotated);
          setImagePreview(URL.createObjectURL(rotated));
          await processFile(rotated, extractionMode);
      } catch(e: any) {
          addLog(`Rotation failed: ${e.message}`, 'error');
          setStatus({ isProcessing: false, progressMessage: '' });
      }
  };

  const handleRunDiagnostics = () => {
      runDiagnostics(addLog);
  };

  const handleDownloadInstaller = () => {
    const script = getInstallerScript();
    const blob = new Blob([script], { type: 'text/x-sh' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'setup_ocr.sh';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    addLog('Installer script downloaded (setup_ocr.sh)', 'success');
  };

  const handleModeChange = (mode: ExtractionMode) => {
      setExtractionMode(mode);
      if (file) {
          processFile(file, mode);
      }
  };

  const handleSendMessage = async (text: string) => {
      setMessages(prev => [...prev, { role: 'user', text }]);
      setTimeout(() => {
          let response = "I can help you analyze this document once it's processed.";
          if (extractedText) {
              response = "Chat functionality requires an LLM backend. Currently running in Offline OCR mode. \n\nExtracted context available: " + extractedText.substring(0, 100) + "...";
          }
          setMessages(prev => [...prev, { role: 'model', text: response }]);
      }, 500);
  };

  return (
    <div className="flex flex-col h-screen bg-slate-900 text-slate-200 font-sans selection:bg-blue-500/30">
      <header className="flex items-center justify-between px-6 py-3 bg-slate-950 border-b border-slate-800 shadow-md z-20">
        <div className="flex items-center space-x-3">
          <div className="p-2 bg-blue-600 rounded-lg shadow-lg shadow-blue-900/20">
            <FileText size={24} className="text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">DockerOCR</h1>
            <div className="flex items-center space-x-2 text-xs text-slate-500 font-medium">
                <span>{activeEngine === 'docker' ? 'LOCAL ENGINE' : 'OFFLINE MODE (BROWSER)'}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center space-x-4">
           <button 
             onClick={() => setShowSetup(true)}
             className="flex items-center space-x-2 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md border border-slate-700 transition-colors text-xs font-bold uppercase tracking-wider"
           >
             <Settings size={14} />
             <span>Setup</span>
           </button>

           <button 
             onClick={() => setShowSetup(true)}
             className={`flex items-center space-x-2 px-3 py-1.5 rounded-full border transition-all duration-300 ${
               dockerHealth.status === 'healthy' 
                 ? 'bg-green-500/10 border-green-500/20 text-green-400 hover:bg-green-500/20' 
                 : 'bg-red-500/10 border-red-500/20 text-red-400 hover:bg-red-500/20 animate-pulse'
             }`}
           >
             {dockerHealth.status === 'healthy' ? <Cpu size={14} /> : <WifiOff size={14} />}
             <span className="text-xs font-bold tracking-wider">
               {dockerHealth.status === 'healthy' ? 'DOCKER ACTIVE' : 'BACKEND DISCONNECTED'}
             </span>
           </button>
        </div>
      </header>

      <main className="flex-1 flex overflow-hidden">
        <div className="w-1/2 flex flex-col border-r border-slate-800 bg-slate-900/50 p-4 relative">
          {file && imagePreview ? (
            <DocumentViewer 
                imageSrc={imagePreview} 
                onClear={() => { setFile(null); setImagePreview(null); setExtractedText(''); }}
                onRotate={handleRotate}
                isProcessing={status.isProcessing}
            />
          ) : (
            <div className="flex-1 flex flex-col justify-center">
                <FileUpload onFileSelect={handleFileSelect} isProcessing={status.isProcessing} />
            </div>
          )}
          
          {status.isProcessing && (
            <div className="absolute bottom-8 left-1/2 -translate-x-1/2 bg-slate-800/90 backdrop-blur border border-slate-700 px-6 py-3 rounded-full shadow-2xl flex items-center space-x-3 z-30">
              <RefreshCw size={18} className="animate-spin text-blue-400" />
              <span className="text-sm font-medium text-blue-100">{status.progressMessage}</span>
            </div>
          )}
        </div>

        <div className="w-1/2 flex flex-col bg-slate-900">
            <div className="flex border-b border-slate-800 bg-slate-950/50">
                <button 
                    onClick={() => setActiveTab('extract')}
                    className={`flex-1 py-3 text-sm font-medium border-b-2 transition-colors ${activeTab === 'extract' ? 'border-blue-500 text-blue-400 bg-slate-800/50' : 'border-transparent text-slate-500 hover:text-slate-300'}`}
                >
                    Extraction
                </button>
                <button 
                    onClick={() => setActiveTab('chat')}
                    className={`flex-1 py-3 text-sm font-medium border-b-2 transition-colors ${activeTab === 'chat' ? 'border-blue-500 text-blue-400 bg-slate-800/50' : 'border-transparent text-slate-500 hover:text-slate-300'}`}
                >
                    Chat
                </button>
            </div>

            <div className="flex-1 p-4 overflow-hidden">
                {activeTab === 'extract' ? (
                    <>
                        <div className="flex justify-end mb-4">
                            <div className="bg-slate-800 rounded-lg p-1 flex border border-slate-700">
                                <button 
                                    onClick={() => handleModeChange('layout')}
                                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${extractionMode === 'layout' ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-400 hover:text-white'}`}
                                >
                                    Layout
                                </button>
                                <button 
                                    onClick={() => handleModeChange('json')}
                                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${extractionMode === 'json' ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-400 hover:text-white'}`}
                                >
                                    JSON
                                </button>
                            </div>
                        </div>
                        <ExtractionResult text={extractedText} onChange={setExtractedText} mode={extractionMode} />
                    </>
                ) : (
                    <ChatInterface 
                        messages={messages} 
                        onSendMessage={handleSendMessage} 
                        isProcessing={status.isProcessing}
                        disabled={!extractedText}
                    />
                )}
            </div>
        </div>
      </main>

      <div className="h-[200px] flex-shrink-0">
        <Terminal logs={logs} health={dockerHealth} onDiagnostics={handleRunDiagnostics} />
      </div>

      {showSetup && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-800 rounded-2xl border border-slate-700 shadow-2xl max-w-2xl w-full overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-slate-700 flex justify-between items-start bg-slate-900/50">
              <div>
                <h2 className="text-xl font-bold text-white flex items-center gap-2">
                  <Server className="text-blue-400" />
                  Local Backend Setup
                </h2>
                <p className="text-slate-400 text-sm mt-1">Unlock high-accuracy OCR by running the backend locally.</p>
              </div>
              <button onClick={() => setShowSetup(false)} className="text-slate-500 hover:text-white transition-colors">
                <X size={24} />
              </button>
            </div>
            
            <div className="p-6 space-y-6 overflow-y-auto">
              <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-4">
                <h3 className="text-blue-400 font-semibold mb-2 text-sm uppercase tracking-wider">Why Upgrade?</h3>
                <p className="text-slate-300 text-sm leading-relaxed">
                  The offline browser engine struggles with complex tables, faint headers, and dense layouts. 
                  PaddleOCR runs locally in Docker and provides backend-grade accuracy for free.
                </p>
              </div>

              <div className="space-y-4">
                <div className="flex items-start gap-4">
                    <div className="bg-slate-700 text-white w-8 h-8 rounded-full flex items-center justify-center font-bold flex-shrink-0">1</div>
                    <div className="flex-1">
                        <h4 className="text-white font-medium mb-1">Download Installer</h4>
                        <p className="text-slate-400 text-sm mb-3">Get the self-contained setup script (creates Dockerfile, app.py, etc).</p>
                        <button 
                            onClick={handleDownloadInstaller}
                            className="flex items-center space-x-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg font-medium transition-all shadow-lg hover:shadow-blue-500/25"
                        >
                            <Download size={18} />
                            <span>Download setup_ocr.sh</span>
                        </button>
                    </div>
                </div>

                <div className="flex items-start gap-4">
                    <div className="bg-slate-700 text-white w-8 h-8 rounded-full flex items-center justify-center font-bold flex-shrink-0">2</div>
                    <div className="flex-1">
                        <h4 className="text-white font-medium mb-1">Run Installer</h4>
                        <p className="text-slate-400 text-sm mb-2">Open your terminal in the project folder and run:</p>
                        <div className="bg-slate-950 rounded-lg p-3 font-mono text-sm text-green-400 border border-slate-800 flex justify-between items-center group">
                            <code>sh setup_ocr.sh</code>
                            <button 
                                onClick={() => navigator.clipboard.writeText('sh setup_ocr.sh')}
                                className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition-all"
                                title="Copy"
                            >
                                <Copy size={14} />
                            </button>
                        </div>
                    </div>
                </div>
              </div>
            </div>
            
            <div className="p-4 bg-slate-950 border-t border-slate-800 text-center">
                <p className="text-xs text-slate-500">
                    Once the script finishes, the status indicator will turn <span className="text-green-400 font-bold">GREEN</span> automatically.
                </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
