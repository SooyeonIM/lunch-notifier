import { useState, useEffect, useMemo } from 'react';
import { LogIn, Clock, Bell, Settings, Utensils, ArrowRight, UserCheck, AlertCircle, CheckCircle2 } from 'lucide-react';
import { format, differenceInMinutes, differenceInSeconds, parseISO, differenceInCalendarWeeks } from 'date-fns';
import { db } from './firebase';
import { ref, onValue, set, update } from 'firebase/database';

function getInitialClassesForDate(date) {
  // 기준일: 2026년 3월 2일 (이 주에는 1반부터 시작)
  const baseDate = new Date(2026, 2, 2); 
  const weeksDiff = differenceInCalendarWeeks(date, baseDate, { weekStartsOn: 1 });
  
  let startClass = (1 + weeksDiff) % 8;
  if (startClass <= 0) startClass += 8;
  
  const classOrder = [];
  for (let i = 0; i < 8; i++) {
    let cls = startClass + i;
    if (cls > 8) cls -= 8;
    classOrder.push(cls);
  }
  
  const assigned_times = ['12:00', '12:05', '12:07', '12:10', '12:15', '12:20', '12:25', '12:30'];
  
  return classOrder.map((class_id, index) => ({
    class_id,
    assigned_time: assigned_times[index],
    is_started: false,
    is_eating: false,
    is_called: false,
    started_at: null
  }));
}

function App() {
  const [role, setRole] = useState(null);
  const [dbData, setDbData] = useState({ classes: [], reset_status: null });
  const [currentTime, setCurrentTime] = useState(new Date());

  const classes = dbData.classes || [];
  const reset_status = dbData.reset_status;

  // 1초마다 현재 시간 업데이트
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Firebase Realtime Database 동기화 연결
  useEffect(() => {
    if (!import.meta.env.VITE_FIREBASE_API_KEY) {
      console.warn("Firebase 설정이 없습니다.");
      return;
    }

    const rootRef = ref(db, '/');
    const unsubscribe = onValue(rootRef, (snapshot) => {
      const data = snapshot.val();
      if (data && data.classes) {
        setDbData({ classes: data.classes.filter(Boolean), reset_status: data.reset_status });
      } else {
        // 완전 최초 접속 시 초기화
        const now = new Date();
        const todayStr = format(now, 'yyyy-MM-dd');
        const isPast1PM = now.getHours() >= 13;
        const desiredStatus = todayStr + (isPast1PM ? '_after1pm' : '_morning');
        
        set(rootRef, {
          classes: getInitialClassesForDate(now),
          reset_status: desiredStatus
        });
      }
    });

    return () => unsubscribe();
  }, []);

  // 1. 오후 1시(13:00) 리셋 로직 및 2. 자동 10분 '식사중' 전환
  useEffect(() => {
    if (!classes.length || !import.meta.env.VITE_FIREBASE_API_KEY) return;

    // --- 1. 오후 1시 원상복귀 리셋 + 주(week) 변경 감지 ---
    // weekKey: 주의 월요일 날짜 문자열로 어느 주인지 고정 추적
    const dayOfWeek = currentTime.getDay(); // 0=일, 1=월 ...
    const daysToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(currentTime);
    monday.setDate(currentTime.getDate() + daysToMonday);
    const weekKey = format(monday, 'yyyy-MM-dd');

    const todayStr = format(currentTime, 'yyyy-MM-dd');
    const isPast1PM = currentTime.getHours() >= 13;
    // 리셋 기준: 날짜+시간대+주 묶어 관리
    const desiredStatus = `week_${weekKey}__${todayStr}${isPast1PM ? '_after1pm' : '_morning'}`;
    
    if (reset_status && reset_status !== desiredStatus) {
      // 주가 바뀌었거나 1PM이 지났을 때 전체 초기화
      set(ref(db, '/'), {
        classes: getInitialClassesForDate(currentTime),
        reset_status: desiredStatus
      });
      return;
    }

    // --- 2. 자동식사 전환 ---
    let shouldUpdateEating = false;
    classes.forEach((cls) => {
      if (cls.is_started && !cls.is_eating && cls.started_at) {
        const startedDate = parseISO(cls.started_at);
        if (differenceInMinutes(currentTime, startedDate) >= 10) {
           // 무한 갱신 방지를 위해 본인/마스터 화면에서만 DB에 전송
           if (role === cls.class_id || role === 'cafeteria') {
             const classIndex = classes.findIndex(c => c.class_id === cls.class_id);
             update(ref(db, `classes/${classIndex}`), { is_eating: true });
           }
        }
      }
    });
  }, [currentTime, classes, role, reset_status]);

  // 화면 표출 필터링 -> '식사중'인 반은 지우고 액티브 리스트만 생성
  const sortedActiveClasses = useMemo(() => {
    return [...classes]
      .filter(c => !c.is_eating)
      .sort((a, b) => a.assigned_time.localeCompare(b.assigned_time));
  }, [classes]);

  // 식사 완료/중인 반들 확인용 리스트
  const eatenClasses = useMemo(() => {
    return classes.filter(c => c.is_eating);
  }, [classes]);

  const handleLogin = (selectedRole) => setRole(selectedRole);

  const updateClassInFirebase = (class_id, updates) => {
    const classIndex = classes.findIndex(c => c.class_id === class_id);
    if (classIndex !== -1 && import.meta.env.VITE_FIREBASE_API_KEY) {
      update(ref(db, `classes/${classIndex}`), updates);
    }
  };

  const handleStart = (class_id) => {
    updateClassInFirebase(class_id, { is_started: true, started_at: new Date().toISOString() });
  };

  const handleEating = (class_id) => {
    updateClassInFirebase(class_id, { is_eating: true });
  };

  const handleCall = (class_id) => {
    updateClassInFirebase(class_id, { is_called: true });
    try {
      if ('vibrate' in navigator) navigator.vibrate([200, 100, 200]);
    } catch(e) {}
  };

  const handleRestore = (class_id) => {
    if (window.confirm(`${class_id}반을 식사 완료 상태에서 복구하시겠습니까?\n(잘못 눌렀을 때만 사용하세요)`)) {
      updateClassInFirebase(class_id, { is_eating: false });
    }
  };

  const handleDelay = (class_id) => {
    // 버그 수정: 식사 중인 제외 후 액티브 명단 안에서 정확하게 뒷 반과 시간 스왑
    const idx = sortedActiveClasses.findIndex(c => c.class_id === class_id);
    if (idx === -1 || idx === sortedActiveClasses.length - 1) return; // 뒤로 미룰 대상 없음
    
    const classToDelay = sortedActiveClasses[idx];
    const nextClassInLine = sortedActiveClasses[idx + 1];
    
    // DB 업데이트를 위한 원본 인덱스
    const arrayIndexOfDelayed = classes.findIndex(c => c.class_id === classToDelay.class_id);
    const arrayIndexOfNext = classes.findIndex(c => c.class_id === nextClassInLine.class_id);
    
    if (import.meta.env.VITE_FIREBASE_API_KEY) {
      const updates = {};
      updates[`classes/${arrayIndexOfDelayed}/assigned_time`] = nextClassInLine.assigned_time;
      updates[`classes/${arrayIndexOfNext}/assigned_time`] = classToDelay.assigned_time;
      update(ref(db), updates);
    }
  };

  const handleManualReset = () => {
    if (window.confirm("지금 즉시 모든 반의 줄서기 상태를 초기 상태로 강제 리셋하시겠습니까?\n(오류가 꼬였을 때만 사용하세요)")) {
      const now = new Date();
      const todayStr = format(now, 'yyyy-MM-dd');
      const isPast1PM = now.getHours() >= 13;
      const desiredStatus = todayStr + (isPast1PM ? '_after1pm' : '_morning') + '_manual_' + now.getTime();
      
      if (import.meta.env.VITE_FIREBASE_API_KEY) {
        set(ref(db, '/'), {
          classes: getInitialClassesForDate(now),
          reset_status: desiredStatus
        });
      }
    }
  };

  if (!role) {
    return (
      <div className="flex-center" style={{ minHeight: '100vh', flexDirection: 'column', gap: '2rem' }}>
        <div className="glass-panel" style={{ padding: '3rem', maxWidth: '400px', width: '100%', textAlign: 'center' }}>
          <Utensils size={48} color="var(--accent-color)" style={{ margin: '0 auto 1.5rem auto' }} />
          <h1 style={{ marginBottom: '0.5rem' }}>급식순서알리미</h1>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '2.5rem' }}>당신의 반 또는 역할을 선택해주세요</p>
          
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '2rem' }}>
            {[1, 2, 3, 4, 5, 6, 7, 8].map(num => (
              <button key={num} onClick={() => handleLogin(num)} className="btn">
                {num}반
              </button>
            ))}
          </div>
          
          <button onClick={() => handleLogin('cafeteria')} className="btn btn-primary" style={{ width: '100%', padding: '1rem', marginBottom: '1rem' }}>
            <Settings size={20} /> 급식실 관리자 모드
          </button>

          <button onClick={handleManualReset} className="btn" style={{ width: '100%', padding: '1rem', background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', borderColor: 'rgba(239, 68, 68, 0.3)' }}>
            ⚠️ 강제 초기화 (오류 발생 시 리셋)
          </button>
        </div>
      </div>
    );
  }

  const isMaster = role === 'cafeteria';

  return (
    <>
      <header className="glass-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <Utensils color="var(--accent-color)" />
          <h2 style={{ margin: 0 }}>
            {isMaster ? '급식실 실시간 모니터링' : `${role}반 급식 대시보드`}
          </h2>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '2rem' }}>
          <div style={{ fontSize: '1.25rem', fontWeight: 700, fontFamily: 'monospace' }}>
            {format(currentTime, 'HH:mm:ss')}
          </div>
          <button onClick={() => setRole(null)} className="btn" style={{ padding: '0.5rem 1rem' }}>로그아웃</button>
        </div>
      </header>

      {/* 완료된/식사 중인 반 리스트 컴팩트 모드 */}
      {eatenClasses.length > 0 && (
        <div style={{ marginBottom: '1rem', paddingBottom: '1rem', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
          <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <CheckCircle2 size={16} /> 식사 시작 (화면 숨김 처리됨)
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {eatenClasses.map(cls => (
              <span key={cls.class_id} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', background: 'rgba(255,255,255,0.03)', padding: '0.3rem 0.6rem', borderRadius: '4px', fontSize: '0.85rem', color: '#64748b' }}>
                {cls.class_id}반
                {isMaster && (
                  <button
                    onClick={() => handleRestore(cls.class_id)}
                    title={`${cls.class_id}반 복구`}
                    style={{ background: 'none', border: '1px solid rgba(100,116,139,0.5)', borderRadius: '3px', color: '#94a3b8', cursor: 'pointer', padding: '0 0.3rem', fontSize: '0.75rem', lineHeight: '1.4' }}
                  >
                    복구
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      <main className="dashboard-grid">
        {/* 식사 전 대기 또는 이동 중인 반들만 우선 출력 */}
        {sortedActiveClasses.map(cls => {
          const hasPerm = isMaster || role === cls.class_id;
          
          let statusClass = 'status-waiting';
          let statusLabel = '대기 중';
          
          if (cls.is_called) {
            statusClass = 'status-called';
            statusLabel = '호출됨 (급식실로 바로 이동!)';
          } else if (cls.is_started) {
            statusClass = 'status-started';
            statusLabel = '줄서기 완료 (이동 대기)';
          }

          const [hours, mins] = cls.assigned_time.split(':');
          const assignedDate = new Date(currentTime);
          assignedDate.setHours(parseInt(hours), parseInt(mins), 0, 0);
          const minutesUntil = differenceInMinutes(assignedDate, currentTime);
          const secondsUntil = differenceInSeconds(assignedDate, currentTime) % 60;
          
          const isImminent = !cls.is_started && minutesUntil <= 3 && minutesUntil >= 0;

          return (
            <div key={cls.class_id} className={`glass-panel class-card ${statusClass}`}>
              <div className="card-header">
                <h3 className="class-name">{cls.class_id}반</h3>
                <span className="assigned-time">{cls.assigned_time}</span>
              </div>
              
              <div className="card-info">
                <div className="info-row">
                  <span>현재 상태</span>
                  <span className={`info-value ${isImminent ? 'pulse' : ''}`} style={isImminent ? { color: '#f87171' } : {}}>
                    {isImminent ? `🚨 출발 임박 (${minutesUntil}분 ${secondsUntil}초 전)` : statusLabel}
                  </span>
                </div>
                {cls.started_at && (
                  <div className="info-row">
                    <span>줄선 시각</span>
                    <span className="info-value">{format(parseISO(cls.started_at), 'HH:mm:ss')}</span>
                  </div>
                )}
              </div>
              
              <div className="card-actions mt-4 text-center">
                {/* 줄서기 시작: 줄 안 선 경우만 활성, 선 후에는 '식사 시작'으로 전환 */}
                {!cls.is_started ? (
                  <button 
                    disabled={!hasPerm} 
                    onClick={() => handleStart(cls.class_id)} 
                    className="btn btn-success action-row-full"
                  >
                    <UserCheck size={18} /> 줄서기 시작
                  </button>
                ) : (
                  <button 
                    disabled={!hasPerm} 
                    onClick={() => handleEating(cls.class_id)} 
                    className="btn btn-secondary action-row-full"
                  >
                    <Utensils size={18} /> 식사 시작 (착석 완료)
                  </button>
                )}

                {/* 호출하기: 급식실 역할이면 항상 표시, 이미 호출된 경우 비활성 */}
                <button 
                  disabled={!isMaster || cls.is_called}
                  onClick={() => handleCall(cls.class_id)} 
                  className="btn btn-warning action-row-full"
                >
                  <Bell size={18} /> {cls.is_called ? '호출 완료' : '호출하기'}
                </button>

                {/* 순서 미루기: 마지막 반이거나 권한 없으면 비활성 */}
                <button 
                  disabled={!hasPerm || cls.is_called || sortedActiveClasses[sortedActiveClasses.length-1].class_id === cls.class_id} 
                  onClick={() => handleDelay(cls.class_id)} 
                  className="btn action-row-full"
                >
                  <ArrowRight size={18} /> 순서 1칸 미루기
                </button>
              </div>
              
              {role === cls.class_id && cls.is_called && (
                <div style={{ marginTop: '1rem', padding: '1rem', background: 'rgba(245, 158, 11, 0.2)', borderRadius: '8px', color: '#fcd34d', fontWeight: 'bold', textAlign: 'center', border: '1px solid rgba(245, 158, 11, 0.5)' }}>
                  <AlertCircle size={20} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '0.5rem' }} />
                  급식실에서 빨리 오라고 호출했습니다!
                </div>
              )}
            </div>
          );
        })}
      </main>
    </>

  );
}

export default App;
