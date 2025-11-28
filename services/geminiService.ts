
import { OCRResponse } from "../types";
// Use namespace import to handle both default and named exports safely
import * as TesseractModule from 'tesseract.js';

const API_BASE = "http://localhost:5000";

// Robustly get the createWorker function from the module or its default export
// @ts-ignore
const createWorker = TesseractModule.createWorker || TesseractModule.default?.createWorker;

/**
 * Polls the Docker container health endpoint.
 */
export const checkDockerHealth = async (): Promise<boolean> => {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2000);
    
    const response = await fetch(`${API_BASE}/health`, { 
      signal: controller.signal,
      method: 'GET',
      headers: { 'Accept': 'application/json' }
    });
    
    clearTimeout(timeoutId);
    return response.ok;
  } catch (error) {
    return false;
  }
};

/**
 * Helper to sanitize logs (remove base64, truncate stacks)
 */
const sanitizeLog = (message: string): string => {
    if (!message) return '';
    let clean = message;
    
    // 1. Remove standard Data URIs
    clean = clean.replace(/data:[a-zA-Z0-9\/]+;base64,[a-zA-Z0-9+/=]+/g, '[Base64 Data Omitted]');
    
    // 2. Remove long continuous strings (often stack trace dumps of base64)
    clean = clean.replace(/[a-zA-Z0-9+/=]{200,}/g, '[Long Base64 String Omitted]');

    // 3. Truncate overall length if still huge
    if (clean.length > 500) {
        clean = clean.substring(0, 500) + '... [Truncated]';
    }
    return clean;
};

/**
 * Enhances image quality for OCR:
 * 1. Resize to max 2000px width (Optimal for Tesseract)
 * 2. Grayscale (Reduces color noise from badges)
 * 3. Padding (15%)
 */
const enhanceAndPadImage = (file: File, onLog?: (msg: string, level: any) => void): Promise<File> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return reject(new Error('Could not get canvas context'));
        }

        // 1. Resize Logic (Target ~2000px width for A4-like density)
        const MAX_WIDTH = 2000;
        let width = img.width;
        let height = img.height;
        
        if (width > MAX_WIDTH) {
            const scale = MAX_WIDTH / width;
            width = Math.floor(width * scale);
            height = Math.floor(height * scale);
            onLog?.(`Resizing image from ${img.width}x${img.height} to ${width}x${height} for optimal OCR...`, 'info');
        } else {
            onLog?.(`Using native resolution ${width}x${height}...`, 'info');
        }

        const padding = Math.floor(Math.max(width, height) * 0.15); // 15% Padding
        canvas.width = width + (padding * 2);
        canvas.height = height + (padding * 2);

        // Fill White Background
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Draw Image (Resized)
        ctx.drawImage(img, padding, padding, width, height);
        
        // 2. Apply Grayscale (Luminosity) directly to pixel data
        // This removes color distractions (like green badges) better than filters
        const imageData = ctx.getImageData(padding, padding, width, height);
        const data = imageData.data;
        for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            // Luminosity formula: 0.21 R + 0.72 G + 0.07 B
            const v = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            data[i] = data[i + 1] = data[i + 2] = v;
        }
        ctx.putImageData(imageData, padding, padding);
        onLog?.('Applied Grayscale (Luminosity) filter', 'info');
        
        canvas.toBlob((blob) => {
          if (blob) {
            resolve(new File([blob], file.name, { type: 'image/jpeg' }));
          } else {
            reject(new Error('Canvas to Blob failed'));
          }
        }, 'image/jpeg', 0.95);
      };
      img.onerror = () => reject(new Error('Failed to load image for enhancement'));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to read file for enhancement'));
    reader.readAsDataURL(file);
  });
};

/**
 * Rotates an image file by specific angle using Canvas.
 * Angle is in Degrees Clockwise.
 */
const rotateImageCanvas = (file: File, angleDegrees: number): Promise<File> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return reject(new Error('Could not get canvas context'));
        }

        const angle = (angleDegrees * Math.PI) / 180;
        
        // Swap dimensions for 90/270 degree rotations
        const absAngle = Math.abs(angleDegrees);
        const isPerpendicular = Math.abs(absAngle - 90) < 0.1 || Math.abs(absAngle - 270) < 0.1;

        if (isPerpendicular) {
            canvas.width = img.height;
            canvas.height = img.width;
        } else {
            canvas.width = img.width;
            canvas.height = img.height;
        }

        ctx.save();
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(angle);
        ctx.drawImage(img, -img.width / 2, -img.height / 2);
        ctx.restore();
        
        canvas.toBlob((blob) => {
          if (blob) {
            resolve(new File([blob], file.name, { type: 'image/jpeg' }));
          } else {
            reject(new Error('Canvas to Blob failed'));
          }
        }, 'image/jpeg', 0.95);
      };
      img.onerror = () => reject(new Error('Failed to load image for rotation'));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to load image for rotation'));
    reader.readAsDataURL(file);
  });
};

export const rotateDocument = async (file: File, degrees: number): Promise<File> => {
    return rotateImageCanvas(file, degrees);
};

/**
 * Detects text orientation using Tesseract OSD.
 * Returns angle in degrees Clockwise from Upright.
 */
const detectOrientationOSD = async (
  file: File,
  onLog?: (message: string, level?: 'info' | 'warn' | 'success' | 'error') => void
): Promise<number> => {
  let worker = null;
  try {
    // FIX: Initialize specifically with 'osd' language to ensure Legacy engine availability
    onLog?.('Initializing OSD Worker (osd / OEM 3)...', 'info');
    
    worker = await createWorker('osd', 3, {
      logger: (m) => {
          if (m.status.includes('loading')) onLog?.(`[Tesseract OSD] ${m.status}`, 'info');
      } 
    });
    
    onLog?.('Loading OSD trained data...', 'info');
    await worker.loadLanguage('osd');
    
    onLog?.('Initializing with "osd" language...', 'info');
    await worker.initialize('osd');

    await worker.setParameters({
        tessedit_pageseg_mode: '0', // PSM 0: Orientation Only
    });
    
    const result = await worker.detect(file);
    
    if (result && result.data) {
        const safeOutput = sanitizeLog(JSON.stringify(result.data));
        onLog?.(`[Verbatim] OSD Output: ${safeOutput}`, 'info');
        return result.data.orientation_degrees;
    }
    return 0;
  } catch (e: any) {
    onLog?.(`OSD Detection failed: ${sanitizeLog(e.message)}`, 'error');
    if (e.stack) onLog?.(`[Verbatim] Stack: ${sanitizeLog(e.stack)}`, 'error');
    return 0;
  } finally {
    if (worker) await worker.terminate();
  }
};

const getImageDimensions = (file: File): Promise<{width: number, height: number}> => {
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.width, height: img.height });
        img.onerror = () => resolve({ width: 0, height: 0 });
        img.src = URL.createObjectURL(file);
    });
};

/**
 * Preprocesses image: Convert -> Counter-Rotate (EXIF) -> OSD Check -> Rotate -> Enhance/Pad
 */
export const preprocessImage = async (
  file: File,
  onLog?: (message: string, level?: 'info' | 'warn' | 'success' | 'error') => void
): Promise<File> => {
  let processedFile = file;
  const originalFile = file;

  // 1. Convert HEIC
  if (file.name.toLowerCase().endsWith('.heic') || file.type === 'image/heic') {
    if (window.heic2any) {
      onLog?.('Detected HEIC image, converting to JPEG...', 'info');
      try {
        const blob = await window.heic2any({ 
          blob: file, 
          toType: 'image/jpeg',
          quality: 0.9 
        });
        const processedBlob = Array.isArray(blob) ? blob[0] : blob;
        processedFile = new File([processedBlob], file.name.replace(/\.heic$/i, '.jpg'), { type: 'image/jpeg' });
        
        const dims = await getImageDimensions(processedFile);
        onLog?.(`[Verbatim] Converted Dimensions: ${dims.width}x${dims.height}`, 'info');
      } catch (e) {
        console.error("HEIC conversion failed:", e);
        throw new Error("Failed to convert HEIC image.");
      }
    }
  }

  // 2. EXIF Counter-Rotation (Stage 1)
  let exifAngle = 0;
  if (window.exifr) {
      try {
          const orientation = await window.exifr.orientation(originalFile);
          if (orientation) {
            onLog?.(`[Verbatim] EXIF Orientation: ${orientation}`, 'info');
            // Counter-Rotate: Apply negative of standard correction
            switch (orientation) {
                case 3: exifAngle = -180; break; 
                case 6: exifAngle = -90; break; 
                case 8: exifAngle = 90; break;   
            }
          }
      } catch (e) {
         // ignore
      }
  }

  if (exifAngle !== 0) {
      onLog?.(`Stage 1: Applying EXIF COUNTER rotation (${exifAngle}°)...`, 'info');
      processedFile = await rotateImageCanvas(processedFile, exifAngle);
  }

  // 3. OSD Detection & Correction (Stage 2)
  onLog?.('Stage 2: Checking visual orientation (OSD)...', 'info');
  const osdAngle = await detectOrientationOSD(processedFile, onLog);
  
  if (osdAngle !== 0 && osdAngle !== 360) {
      const correctionAngle = -osdAngle;
      onLog?.(`OSD Correction Needed. Rotating ${correctionAngle}° (Detected: ${osdAngle}°)...`, 'info');
      processedFile = await rotateImageCanvas(processedFile, correctionAngle);
      onLog?.('OSD correction applied', 'success');
  } else {
      onLog?.('Orientation verified upright (OSD 0°)', 'info');
  }
  
  // 4. Enhance & Pad
  try {
      onLog?.('Enhancing image (Resize/Grayscale/Pad)...', 'info');
      processedFile = await enhanceAndPadImage(processedFile, onLog);
  } catch (e) {
      console.warn("Enhancement failed", e);
  }

  return processedFile;
};

export const processDocumentWithDocker = async (
  file: File,
  mode: 'layout' | 'json',
  onLog?: (message: string, level?: 'info' | 'warn' | 'success' | 'error') => void
): Promise<OCRResponse> => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('mode', mode);

  try {
    const response = await fetch(`${API_BASE}/ocr`, {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Server Error: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    return {
      text: data.text || JSON.stringify(data, null, 2),
      confidence: data.confidence,
      processing_time: data.processing_time
    };
  } catch (error) {
    throw error;
  }
};

export const processDocumentWithTesseract = async (
  file: File,
  mode: 'layout' | 'json',
  onLog?: (message: string, level?: 'info' | 'warn' | 'success' | 'error') => void
): Promise<OCRResponse> => {
  const startTime = performance.now();
  let worker = null;
  
  if (!createWorker) {
      throw new Error("Tesseract library failed to load");
  }

  try {
    onLog?.('Initializing Tesseract worker (OEM 3)...', 'info');
    
    // VERBOSE LOGGER: Log all status updates
    worker = await createWorker('eng', 3, {
        logger: (m) => {
            const pct = Math.floor(m.progress * 100);
            if (m.status === 'recognizing text') {
                // Throttle progress logs to avoid freezing UI (every 10%)
                if (pct % 10 === 0) {
                    onLog?.(`[Tesseract] Status: ${m.status} (${pct}%)`, 'info');
                }
            } else {
                onLog?.(`[Tesseract] Status: ${m.status}`, 'info');
            }
        }
    });
    
    await worker.setParameters({
        tessedit_pageseg_mode: '1', // PSM 1: Auto+OSD. Best for multi-column lists.
        preserve_interword_spaces: '1',
        user_defined_dpi: '300', 
        tessedit_do_invert: '0', // DISABLE inverted text detection (ignores dark badges)
    });

    onLog?.('Recognizing text...', 'info');
    
    const result = await worker.recognize(file, {
      rotateAuto: false, // We rely on our OSD preprocessing
    });
    
    const endTime = performance.now();
    let textOutput = result.data.text;

    if (mode === 'json') {
      const structure = {
        engine: "tesseract-wasm",
        oem: "3",
        psm: "1",
        confidence: result.data.confidence,
        blocks: result.data.blocks?.map(block => ({
          text: block.text.trim(),
          confidence: block.confidence,
          bbox: block.bbox
        })),
      };
      textOutput = JSON.stringify(structure, null, 2);
    }

    return {
      text: textOutput,
      confidence: result.data.confidence / 100,
      processing_time: (endTime - startTime) / 1000
    };
  } catch (error: any) {
    console.error("Tesseract Error:", error);
    throw new Error(`Browser OCR failed: ${sanitizeLog(error.message) || 'Unknown error'}`);
  } finally {
    if (worker) await worker.terminate();
  }
};
