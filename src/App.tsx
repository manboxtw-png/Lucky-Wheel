import React, { useState, useEffect, useRef } from 'react';
import confetti from 'canvas-confetti';
import { Play, Settings2, Trophy, AlertCircle, History, LogIn, LogOut, User as UserIcon } from 'lucide-react';
import { auth, db, loginWithGoogle, logout, handleFirestoreError, OperationType } from './firebase';
import { collection, addDoc, serverTimestamp, query, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';

interface DrawRecord {
  id: string;
  item: string;
  timestamp: string;
  userName?: string;
}

export default function App() {
  const [inputText, setInputText] = useState("1, 2, 3, 4, 5, 6, 7, 8, 9, 10");
  const [items, setItems] = useState<string[]>([]);
  const [rotation, setRotation] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
  const [winner, setWinner] = useState<string | null>(null);
  const [history, setHistory] = useState<DrawRecord[]>(() => {
    try {
      const saved = localStorage.getItem('drawHistory');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [user, setUser] = useState<User | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const transitionDuration = 5000; // 5 seconds for the physical ease-out feeling

  // Load user auth state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
    });
    return () => unsubscribe();
  }, []);

  // Load history from Firestore
  useEffect(() => {
    const q = query(collection(db, 'drawHistory'), orderBy('createdAt', 'desc'), limit(50));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const records: DrawRecord[] = [];
      snapshot.forEach((doc) => {
        const data = doc.data();
        records.push({
          id: doc.id,
          item: data.item,
          timestamp: data.createdAt ? new Date(data.createdAt.toDate()).toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute:'2-digit', second:'2-digit' }) : '...',
          userName: data.userName
        });
      });
      setHistory(records);
      if (records.length > 0) {
        localStorage.setItem('drawHistory', JSON.stringify(records));
      }
    }, (error) => {
      console.error("Firestore read failed, using local historical data.", error);
    });
    return () => unsubscribe();
  }, []);

  // Parse input text into items safely
  useEffect(() => {
    const newItems = inputText.split(',')
      .map(s => s.trim())
      .filter(Boolean);
    
    if (newItems.length === 0) {
      setItems(['請輸入選項']);
    } else {
      setItems(newItems);
    }
    // We clear rotation and winner when items change to prevent logic desync
    setWinner(null);
    setRotation(0);
  }, [inputText]);

  // Draw the actual high-resolution canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || items.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 600;
    const dpr = window.devicePixelRatio || 1;
    
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `100%`;
    canvas.style.maxWidth = `${size}px`;
    canvas.style.aspectRatio = '1 / 1';
    
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 10; // slightly inset

    items.forEach((item, i) => {
      const sliceAngle = (2 * Math.PI) / items.length;
      const startAngle = i * sliceAngle;
      const endAngle = (i + 1) * sliceAngle;
      
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, startAngle, endAngle);
      ctx.closePath();
      
      // Beautiful vivid vibrant palette via HSL
      const hue = (i * 360) / items.length;
      ctx.fillStyle = `hsl(${hue}, 85%, 60%)`;
      ctx.fill();
      
      // Add a stroke partition border
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.stroke();

      // Text Drawing 
      ctx.save();
      ctx.translate(cx, cy);
      // Rotate context half a slice to center the text
      ctx.rotate(startAngle + sliceAngle / 2);
      
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      
      // Dynamic font size up to a max
      const maxFontSize = 32;
      const calculatedFont = Math.min(maxFontSize, (radius * 2 * Math.PI) / items.length / 2.5);
      ctx.font = `bold ${Math.max(14, calculatedFont)}px sans-serif`;
      
      // Shadows for contrast
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetX = 1;
      ctx.shadowOffsetY = 1;

      // Truncate long text
      const displayedText = item.length > 12 ? item.substring(0, 11) + '...' : item;
      ctx.fillText(displayedText, radius - 40, 0);
      
      ctx.restore();
    });
    
    // Draw Center Circle decoration
    ctx.beginPath();
    ctx.arc(cx, cy, 30, 0, 2 * Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 4;
    ctx.stroke();
  }, [items]);

  const spinWheel = () => {
    if (isSpinning || items.length <= 1) return;
    
    setIsSpinning(true);
    setWinner(null);

    // Give it 5 to 10 full random spins + random offset
    const randomSpins = Math.floor(Math.random() * 5) + 5;
    const randomOffset = Math.random() * 360;
    const newRotation = rotation + (360 * randomSpins) + randomOffset;
    
    setRotation(newRotation);

    // Wait exactly the CSS transition time to pop confetti
    setTimeout(async () => {
      // Calculate Winner
      const sliceSize = 360 / items.length;
      const normalizedR = newRotation % 360;
      // 270 degrees is top center in standard polar coordinates
      const pointerAngle = (270 - normalizedR + 360) % 360; 
      const winnerIndex = Math.floor(pointerAngle / sliceSize);
      
      const winningItem = items[winnerIndex];
      setWinner(winningItem);
      setIsSpinning(false);
      
      const newRecord: DrawRecord = {
        id: crypto.randomUUID(),
        item: winningItem,
        timestamp: new Date().toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute:'2-digit', second:'2-digit' }),
        userName: user ? (user.displayName || 'Anonymous') : 'Guest'
      };
      
      // Update local optimistically
      setHistory(prev => {
        const updated = [newRecord, ...prev].slice(0, 50);
        localStorage.setItem('drawHistory', JSON.stringify(updated));
        return updated;
      });

      // Update History in Firestore
      try {
        await addDoc(collection(db, 'drawHistory'), {
          item: winningItem,
          createdAt: serverTimestamp(),
          userId: user ? user.uid : 'anonymous',
          userName: user ? (user.displayName || 'Anonymous') : 'Guest'
        });
      } catch (error) {
        console.error("Firestore write failed, falling back to local storage only.", error);
      }

      // Trigger Confetti
      confetti({
        particleCount: 150,
        spread: 80,
        origin: { y: 0.5 },
        colors: ['#FF595E', '#FFCA3A', '#8AC926', '#1982C4', '#6A4C93']
      });

    }, transitionDuration);
  };

  return (
    <div className="min-h-screen bg-neutral-900 text-slate-100 flex flex-col md:flex-row items-center justify-center p-6 lg:p-12 font-sans overflow-hidden">
      
      {/* Left Pane - List & Controls */}
      <div className="w-full md:w-1/3 max-w-md bg-neutral-800 rounded-3xl p-8 shadow-2xl border border-neutral-700 flex flex-col gap-6 z-10">
        <div className="flex items-center gap-3">
          <div className="bg-blue-500/20 p-3 rounded-2xl">
            <Settings2 className="w-6 h-6 text-blue-400" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-white">大轉盤名單</h2>
        </div>
        
        <div className="flex flex-col gap-2">
           <label className="text-sm font-medium text-neutral-400">
             以逗號分隔輸入名單 (例如: 1, 2, 3...)
           </label>
           <textarea
            className="w-full h-32 md:h-48 bg-neutral-900 border border-neutral-700 rounded-xl p-4 text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all resize-none shadow-inner"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={isSpinning}
            placeholder="1, 2, 3, 4, 5..."
          />
          {items.length <= 1 && (
            <p className="text-red-400 text-sm flex items-center gap-1 mt-1">
              <AlertCircle className="w-4 h-4"/> 至少需要兩個選項才能旋轉
            </p>
          )}
        </div>

        <button
          onClick={spinWheel}
          disabled={isSpinning || items.length <= 1}
          className="relative group w-full py-5 px-6 rounded-2xl font-black text-2xl transition-all duration-200 transform hover:-translate-y-1 active:translate-y-0 disabled:opacity-50 disabled:pointer-events-none disabled:transform-none bg-gradient-to-r from-blue-500 to-indigo-600 shadow-[0_0_40px_-5px_rgba(59,130,246,0.4)] hover:shadow-[0_0_60px_-10px_rgba(59,130,246,0.6)] text-white flex items-center justify-center gap-3"
        >
          {isSpinning ? (
             <>轉動中...</>
          ) : (
             <>
               <Play className="w-8 h-8 fill-white" />
               開始抽籤
             </>
          )}
        </button>
        
        {!user && (
          <p className="text-xs text-center text-neutral-500 font-medium px-2">
            登入以將您的名稱顯示在排行榜上，否則將以非會員身份標記
          </p>
        )}

        {/* History Section */}
        <div className="mt-2 flex flex-col gap-4 border-t border-neutral-700 pt-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-neutral-300 font-semibold">
              <History className="w-5 h-5" />
              全球抽籤紀錄
            </div>
            
            {user ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-neutral-400 bg-neutral-800 px-2 py-1 rounded-md border border-neutral-700 flex items-center gap-1">
                  <UserIcon className="w-3 h-3" />
                  {user.displayName?.split(' ')[0]}
                </span>
                <button 
                  onClick={logout}
                  className="text-xs flex items-center gap-1 text-neutral-400 hover:text-white transition-colors p-1"
                  title="登出"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button 
                onClick={loginWithGoogle}
                className="text-xs flex items-center gap-1 text-blue-400 hover:text-blue-300 transition-colors bg-blue-500/10 hover:bg-blue-500/20 px-3 py-1.5 rounded-full"
              >
                <LogIn className="w-3 h-3" />
                登入記錄
              </button>
            )}
          </div>
          
          <div className="flex flex-col gap-2 max-h-40 md:max-h-56 overflow-y-auto pr-2 custom-scrollbar">
            {history.length === 0 ? (
              <p className="text-sm text-neutral-500 italic text-center py-4">目前尚無排隊紀錄</p>
            ) : (
              history.map((record, index) => (
                <div 
                  key={record.id} 
                  className={`flex flex-col gap-1 p-3 rounded-xl border ${index === 0 ? 'border-yellow-500/30 bg-yellow-500/10' : 'border-neutral-700 bg-neutral-900'} transition-all`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`font-bold ${index === 0 ? 'text-yellow-400' : 'text-neutral-200'} truncate max-w-[70%]`}>
                      {record.item}
                    </span>
                    <span className="text-xs text-neutral-500 font-mono">
                      {record.timestamp}
                    </span>
                  </div>
                  {record.userName && (
                    <span className="text-[10px] text-neutral-400 font-medium">
                      抽出者: {record.userName}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Right Pane - The Wheel Stage */}
      <div className="flex-1 w-full flex items-center justify-center relative mt-12 md:mt-0 lg:pl-16">
        <div className="relative isolate group">
          
          {/* Static Red Pointer (Absolute at Top Center) */}
          <div className="absolute -top-6 left-1/2 -translate-x-1/2 z-20 drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)]">
            <svg width="48" height="56" viewBox="0 0 48 56" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M24 56L3.21539 20L44.7846 20L24 56Z" fill="#ff2a2a" />
              <rect x="14" width="20" height="26" rx="4" fill="#ff2a2a" />
            </svg>
          </div>

          {/* The Canvas Rotating Wrapper */}
          <div 
            className="rounded-full shadow-[0_0_80px_rgba(0,0,0,0.5)] border-[8px] border-neutral-800 bg-neutral-800 flex items-center justify-center overflow-hidden transition-transform will-change-transform"
            style={{ 
              transform: `rotate(${rotation}deg)`,
              transitionDuration: `${transitionDuration}ms`,
              transitionTimingFunction: 'cubic-bezier(0.2, 0.9, 0.3, 1)', // Snappy start, very smooth long tail
            }}
          >
            <canvas ref={canvasRef} className="block pointer-events-none" />
          </div>
          
        </div>
      </div>

      {/* Winner Congratulations Modal Overlay */}
      {winner && !isSpinning && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in duration-300">
           <div className="bg-white rounded-[2rem] p-10 flex flex-col items-center justify-center shadow-[0_0_100px_rgba(255,255,255,0.2)] transform animate-in zoom-in-95 duration-500 scale-100 max-w-sm mx-4 text-center">
              <div className="bg-yellow-100 p-6 rounded-full mb-6">
                <Trophy className="w-16 h-16 text-yellow-500" />
              </div>
              <h3 className="text-3xl font-bold text-neutral-800 mb-2">恭喜中獎！</h3>
              <p className="text-neutral-500 font-medium mb-6">本次抽出的幸運號碼 / 選項為：</p>
              
              <div className="text-6xl font-black text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600 break-all w-full leading-tight py-2">
                {winner}
              </div>
              
              <button 
                onClick={() => setWinner(null)}
                className="mt-10 px-8 py-4 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl font-bold transition-transform transform hover:scale-105 active:scale-95"
              >
                關閉視窗，繼續抽籤
              </button>
           </div>
        </div>
      )}

    </div>
  );
}
