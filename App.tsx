import React, { useState, useCallback, useEffect } from 'react';
import { FileText, Github, WifiOff, RefreshCw, Cpu, Server } from 'lucide-react';
import { FileUpload } from './components/FileUpload';
import { DocumentViewer } from './components/DocumentViewer';
import { ExtractionResult } from './components/ExtractionResult';
import { Terminal } from './components/Terminal';
import { checkDockerHealth, processDocumentWithDocker, processDocumentWithTesseract, preprocessImage, rotateDocument } from './services/geminiService';
import { LogEntry, ProcessingState, ExtractionMode, DockerHealth, OcrEngine } from './types';

const App: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [extractedText, setExtractedText] = useState<string>('');
  const [extractionMode, setExtractionMode] = useState<ExtractionMode>('layout');
  const [status, setStatus] = useState<ProcessingState>({ isProcessing: false, progressMessage: '' });
  
  // Docker Health State - Initialized to null as per critical rules
  const [dockerHealth, setDockerHealth] = useState<DockerHealth>({ status: 'checking' });
  const [activeEngine, setActiveEngine] = useState<OcrEngine>('docker');
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const addLog = useCallback((message: string, level: LogEntry['level'] = 'info') => {
    const timestamp = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setLogs(prev => [...prev, { timestamp, level, message }]);
  }, []);

  // Poll Docker Health
  useEffect(() => {
    let isMounted = true;
    const check = async () => {
      const isHealthy = await checkDockerHealth();
      if (!isMounted) return;

      if (isHealthy) {
        if (dockerHealth.status !== 'healthy') {
            setDockerHealth({ status: 'healthy' });
            setActiveEngine('docker');
            addLog('Connected to PaddleOCR Docker Container', 'success');
        }
      } else {
        // Fallback to Tesseract if Docker is down
        if (dockerHealth.status !== 'unhealthy') {
            setDockerHealth({ status: 'unhealthy' });
            setActiveEngine('tesseract');
            addLog('Docker unavailable. Offline mode active (Tesseract).', 'warn');
        }
      }
    };

    check(); // Initial check
    const interval = setInterval(check, 5000); // Poll every 5s
    return () => {
        isMounted = false;
        clearInterval(interval);
    };
  }, [addLog, dockerHealth.status]);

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
      setExtractedText('Error processing document. Check terminal for details.');
      addLog(`Extraction failed: ${error.message}`, 'error');
      setStatus({ isProcessing: false, progressMessage: '' });
    }
  };

  const handleFileSelect = useCallback(async (selectedFile: File) => {
    // Clean up old preview
    if (imagePreview) URL.revokeObjectURL(imagePreview);

    // Pre-processing for HEIC files
    let fileToProcess = selectedFile;
    
    setStatus({ isProcessing: true, progressMessage: 'Preprocessing image...' });
    
    try {
      // Pass addLog to show rotation/conversion steps in Terminal
      fileToProcess = await preprocessImage(selectedFile, addLog);
    } catch (err: any) {
      addLog(`Preprocessing failed: ${err.message}`, 'error');
      setStatus({ isProcessing: false, progressMessage: '' });
      return;
    }

    setFile(fileToProcess);
    const objectUrl = URL.createObjectURL(fileToProcess);
    setImagePreview(objectUrl);
    
    // Process with current engine
    await processFile(fileToProcess, extractionMode);
  }, [extractionMode, activeEngine, addLog, imagePreview]);

  const handleRotate = async (direction: 'left' | 'right') => {
    if (!file) return;
    setStatus({ isProcessing: true, progressMessage: 'Rotating image...' });
    
    try {
        const degrees = direction === 'left' ? -90 : 90;
        addLog(`Manual Rotation: ${direction === 'left' ? 'Counter-Clockwise' : 'Clockwise'} 90°`, 'info');
        
        const rotatedFile = await rotateDocument(file, degrees);
        setFile(rotatedFile);
        
        // Update Preview and clean up
        if (imagePreview) URL.revokeObjectURL(imagePreview);
        setImagePreview(URL.createObjectURL(rotatedFile));
        
        // Re-process
        await processFile(rotatedFile, extractionMode);
        
    } catch (e: any) {
        addLog(`Rotation failed: ${e.message}`, 'error');
        setStatus({ isProcessing: false, progressMessage: '' });
    }
  };

  const handleModeChange = async (newMode: ExtractionMode) => {
    if (newMode === extractionMode) return;
    setExtractionMode(newMode);
    addLog(`Switched extraction mode to: ${newMode.toUpperCase()}`, 'info');
    if (file) {
      await processFile(file, newMode);
    }
  };

  const handleClear = () => {
    setFile(null);
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImagePreview(null);
    setExtractedText('');
    addLog('Workspace cleared', 'info');
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 selection:bg-blue-500/30 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-900/50 backdrop-blur-sm h-14 flex-none z-50">
        <div className="max-w-[1920px] mx-auto px-4 h-full flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="bg-blue-600 p-1.5 rounded">
              <FileText size={18} className="text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-100">
                DockerOCR
              </h1>
            </div>
          </div>
          <div className="flex items-center space-x-4">
             <div className={`flex items-center text-xs px-2 py-1 rounded border transition-colors duration-300 ${
                 activeEngine === 'docker' 
                 ? 'bg-blue-900/30 border-blue-700/50 text-blue-300' 
                 : 'bg-slate-800 border-slate-600 text-slate-300'
             }`}>
                 {activeEngine === 'docker' ? <Server size={12} className="mr-1.5" /> : <Cpu size={12} className="mr-1.5" />}
                 <span>{activeEngine === 'docker' ? 'DOCKER ACTIVE' : 'OFFLINE MODE (BROWSER)'}</span>
             </div>
             
             <a href="https://github.com/swipswaps/DockerOCR" target="_blank" rel="noreferrer" className="text-slate-400 hover:text-white transition-colors">
               <Github size={18} />
             </a>
          </div>
        </div>
      </header>

      {/* Main Layout - Fixed height to accommodate Terminal */}
      <main className="flex-1 flex overflow-hidden">
        {/* Left Column (Viewer + Terminal) */}
        <div className="w-1/2 flex flex-col border-r border-slate-800 bg-slate-900/20">
            {/* Document Viewer Area */}
            <div className="flex-1 relative overflow-hidden flex flex-col">
                {!file ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-8">
                         <div className="max-w-md w-full">
                            <FileUpload onFileSelect={handleFileSelect} isProcessing={status.isProcessing} />
                            
                            {/* Contextual Status Message */}
                            {dockerHealth.status === 'unhealthy' && (
                                <div className="mt-6 p-4 bg-slate-900/80 border border-slate-700 rounded-xl text-sm shadow-lg backdrop-blur-sm">
                                    <div className="flex items-center mb-3 text-amber-400">
                                        <WifiOff size={16} className="mr-2"/> 
                                        <span className="font-semibold tracking-wide">Backend Disconnected</span>
                                    </div>
                                    <p className="text-slate-400 mb-4 text-xs leading-relaxed">
                                        To enable high-accuracy PaddleOCR, run these commands in the <strong>project root</strong> (where Dockerfile is located):
                                    </p>
                                    
                                    <div className="space-y-3">
                                        <div>
                                            <div className="flex justify-between text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1">
                                                <span>1. Build Image</span>
                                            </div>
                                            <div className="group relative">
                                                <code className="block bg-black/50 border border-slate-800 p-2.5 rounded-lg font-mono text-xs text-green-400 select-all transition-colors hover:border-slate-600">
                                                    docker build -t swipswaps/paddleocr .
                                                </code>
                                            </div>
                                        </div>
                                        
                                        <div>
                                            <div className="flex justify-between text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1">
                                                <span>2. Run Container</span>
                                            </div>
                                            <div className="group relative">
                                                <code className="block bg-black/50 border border-slate-800 p-2.5 rounded-lg font-mono text-xs text-blue-400 select-all transition-colors hover:border-slate-600">
                                                    docker run -d -p 5000:5000 swipswaps/paddleocr
                                                </code>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}
                         </div>
                    </div>
                ) : (
                    <div className="h-full p-4">
                        <DocumentViewer 
                            imageSrc={imagePreview!} 
                            onClear={handleClear} 
                            onRotate={handleRotate}
                            isProcessing={status.isProcessing}
                        />
                    </div>
                )}
            </div>

            {/* Terminal Area - Fixed 200px Height as per rules */}
            <div className="h-[200px] flex-none">
                <Terminal logs={logs} health={dockerHealth} />
            </div>
        </div>

        {/* Right Column (Results) */}
        <div className="w-1/2 flex flex-col bg-slate-900/10">
            {/* Toolbar */}
            <div className="h-12 border-b border-slate-800 flex items-center justify-between px-4 bg-slate-900/50">
                <div className="flex space-x-2">
                    <button 
                        onClick={() => handleModeChange('layout')}
                        className={`text-xs px-3 py-1.5 rounded-full transition-colors ${extractionMode === 'layout' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
                    >
                        Layout Mode
                    </button>
                    <button 
                        onClick={() => handleModeChange('json')}
                        className={`text-xs px-3 py-1.5 rounded-full transition-colors ${extractionMode === 'json' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
                    >
                        JSON Data
                    </button>
                </div>
                {status.isProcessing && (
                    <div className="flex items-center text-blue-400 text-xs">
                        <RefreshCw size={14} className="animate-spin mr-2" />
                        {status.progressMessage}
                    </div>
                )}
            </div>

            {/* Editor Area */}
            <div className="flex-1 p-4 overflow-hidden">
                <ExtractionResult text={extractedText} onChange={setExtractedText} mode={extractionMode} />
            </div>
        </div>
      </main>
    </div>
  );
};

export default App;