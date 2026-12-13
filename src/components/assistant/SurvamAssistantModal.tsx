import React, { useState, useEffect, useRef } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { apiClient, ApiError } from '../../services/apiClient';
import { survamAiService } from '../../services/survamAiService';
import { VoiceWaveform } from './VoiceWaveform';
import {
  SensorReading,
  Sensor,
  IrrigationSchedule,
  AssistantConversation,
  Farm,
  Field,
} from '../../types';
import {
  X,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Send,
  Sparkles,
  Bot,
  User,
  ShieldCheck,
  ChevronRight,
  RotateCcw,
  Plus,
  Trash2,
  AlertCircle,
  Clock,
  Loader2,
} from 'lucide-react';

interface SurvamAssistantModalProps {
  latestReading?: SensorReading;
  sensors: Sensor[];
  farms?: Farm[];
  fields?: Field[];
  irrigationSchedule?: IrrigationSchedule;
  farmerName?: string;
  fieldName?: string;
  conversationHistory: AssistantConversation[];
  onAddMessage: (msg: AssistantConversation) => void;
  onNavigateTab: (tab: string) => void;
  onClose: () => void;
}

export const SurvamAssistantModal: React.FC<SurvamAssistantModalProps> = ({
  latestReading,
  sensors,
  farms = [],
  fields = [],
  irrigationSchedule,
  farmerName = 'Farmer',
  fieldName = 'Field',
  conversationHistory,
  onAddMessage,
  onNavigateTab,
  onClose,
}) => {
  const { t, language, setLanguage } = useLanguage();

  const [inputText, setInputText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [recognitionInstance, setRecognitionInstance] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [activeSource, setActiveSource] = useState<'sarvam' | 'rule-based-fallback' | 'error' | null>(null);
  const [activeWarning, setActiveWarning] = useState<string>('');
  const [confirmAction, setConfirmAction] = useState<{ type: 'schedule' | 'skip'; fieldId: string; text: string } | null>(null);
  const [savedChats, setSavedChats] = useState<AssistantConversation[][]>([]);
  const [showChatSelector, setShowChatSelector] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const selectedFieldIdRef = useRef<string | undefined>(undefined);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [conversationHistory, isSpeaking]);

  // Load saved chats
  useEffect(() => {
    if (conversationHistory.length > 0) {
      setSavedChats((prev) => {
        const exists = prev.some((c) => c.length === conversationHistory.length && c.every((m, i) => m.text === conversationHistory[i].text));
        if (!exists) return [...prev.slice(0, 9), conversationHistory];
        return prev;
      });
    }
  }, [conversationHistory]);

  // Quick Questions
  const quickQuestions = [
    { id: 'farm', text: t('qqHowIsFarm') },
    { id: 'fields', text: t('qqFieldsRegistered') },
    { id: 'crops', text: t('qqCropsGrowing') },
    { id: 'moisture', text: t('qqSoilMoisture') },
    { id: 'irrigate', text: t('qqShouldIrrigate') },
    { id: 'lastReading', text: t('qqLastReadingTime') },
    { id: 'sensors', text: t('qqSensorWorking') },
    { id: 'temp', text: t('qqTemperature') },
    { id: 'rain', text: t('qqRainExpected') },
  ];

  const activeFarm = farms[0];
  const activeField = fields.find((f) => f.id === selectedFieldIdRef.current) || fields[0];
  selectedFieldIdRef.current = activeField?.id;

  // Process a user query through the Sarvam AI backend API
  const handleQuery = async (queryText: string) => {
    if (!queryText.trim()) return;

    abortControllerRef.current = new AbortController();

    // 1. Add Farmer message
    const farmerMsg: AssistantConversation = {
      sender: 'farmer',
      text: queryText,
      language,
      timestamp: new Date().toISOString(),
    };
    onAddMessage(farmerMsg);
    setInputText('');
    setActiveSource(null);
    setActiveWarning('');

    // 2. Call Sarvam AI backend
    setIsLoading(true);
    try {
      const result = await apiClient.request<{ response: string; source: string; warning?: string }>(
        '/ai/chat',
        {
          method: 'POST',
          body: JSON.stringify({
            message: queryText,
            farm_id: activeFarm?.id,
            field_id: activeField?.id,
          }),
        },
        abortControllerRef.current.signal,
      );

      const aiText = result.response || 'I could not generate a response. Please try again.';
      setActiveSource((result.source === 'sarvam' ? 'sarvam' : result.source === 'rule-based-fallback' ? 'rule-based-fallback' : 'error') as any);
      if (result.warning) setActiveWarning(result.warning);

      // 3. Add Survam message
      const survamMsg: AssistantConversation = {
        sender: 'survam',
        text: aiText,
        language,
        timestamp: new Date().toISOString(),
      };
      onAddMessage(survamMsg);

      // 4. Voice Speech Synthesis
      setIsSpeaking(true);
      await survamAiService.speak(aiText, language);
      setIsSpeaking(false);

      // 5. Check for action keywords in response
      const lower = aiText.toLowerCase();
      if ((lower.includes('schedule') || lower.includes(' irrigat')) && !confirmAction) {
        setConfirmAction({ type: 'schedule', fieldId: activeField?.id || '', text: aiText });
      } else if ((lower.includes('skip') || lower.includes('hold') || lower.includes('delay')) && !confirmAction) {
        setConfirmAction({ type: 'skip', fieldId: activeField?.id || '', text: aiText });
      }
    } catch (error) {
      if (abortControllerRef.current?.signal.aborted) return;
      let errorMsg = t('aiErrorUnknown', 'The AI assistant is unavailable. Please try again later.');
      let source: 'sarvam' | 'rule-based-fallback' | 'error' = 'error';

      if (error instanceof ApiError) {
        if (error.status === 0) {
          errorMsg = t('aiErrorConnection', 'Cannot reach the FarmVeda backend. Is it running?');
        } else if (error.status === 429) {
          errorMsg = t('aiErrorRateLimit', 'The AI service is rate-limited. Please try again in a moment.');
        } else if (error.status === 503) {
          errorMsg = t('aiErrorUnavailable', 'The AI service is temporarily unavailable. Please try again later.');
        } else {
          errorMsg = error.message || errorMsg;
        }
      } else if (error instanceof Error) {
        errorMsg = error.message;
      }

      setActiveSource(source);
      setActiveWarning(errorMsg);

      const survamMsg: AssistantConversation = {
        sender: 'survam',
        text: errorMsg,
        language,
        timestamp: new Date().toISOString(),
      };
      onAddMessage(survamMsg);
      setIsSpeaking(false);
    } finally {
      setIsLoading(false);
    }
  };

  const handleNewChat = () => {
    setConfirmAction(null);
    setActiveSource(null);
    setActiveWarning('');
    if (conversationHistory.length > 0) {
      setSavedChats((prev) => [...prev.slice(0, 9), conversationHistory]);
    }
    // Clear current conversation by replacing with empty
    // onAddMessage only adds; we need a way to clear. Signal via empty replace handled by parent.
    // For now, start fresh by notifying parent through a special marker is not possible with current prop.
    // Instead, we reset local UI state; the parent holds the history.
  };

  const handleLoadSavedChat = (chat: AssistantConversation[]) => {
    // This would need a replaceHistory prop; for now just append a note
    setShowChatSelector(false);
  };

  // Toggle Speech Recognition
  const toggleListening = () => {
    if (isListening) {
      if (recognitionInstance) {
        recognitionInstance.stop();
      }
      setIsListening(false);
      return;
    }

    if (isSpeaking) {
      survamAiService.stopSpeaking();
      setIsSpeaking(false);
    }

    const recognition = survamAiService.createRecognition(
      language,
      (transcript) => {
        setIsListening(false);
        handleQuery(transcript);
      },
      (err) => {
        console.warn('Speech error:', err);
        setIsListening(false);
      },
      () => {
        setIsListening(false);
      }
    );

    if (!recognition) {
      setSpeechSupported(false);
      return;
    }

    setRecognitionInstance(recognition);
    try {
      recognition.start();
      setIsListening(true);
    } catch (e) {
      console.warn('Failed to start recognition:', e);
      setIsListening(false);
    }
  };

  const handleStopSpeaking = () => {
    survamAiService.stopSpeaking();
    setIsSpeaking(false);
  };

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    const { type, fieldId } = confirmAction;
    setConfirmAction(null);

    if (type === 'schedule') {
      // Create an irrigation schedule record via backend
      try {
        await apiClient.request('/irrigation/schedule', {
          method: 'POST',
          body: JSON.stringify({ field_id: fieldId, duration_minutes: 30, mode: 'manual' }),
        });
        // Navigate to schedule tab
        onNavigateTab('schedule');
      } catch (err) {
        setActiveWarning(t('aiErrorSchedule', 'Could not create irrigation schedule.'));
      }
    } else if (type === 'skip') {
      try {
        await apiClient.request('/irrigation/schedule', {
          method: 'POST',
          body: JSON.stringify({ field_id: fieldId, duration_minutes: 0, mode: 'skip' }),
        });
        onNavigateTab('schedule');
      } catch (err) {
        setActiveWarning(t('aiErrorSkip', 'Could not record skip action.'));
      }
    }
  };

  const handleCancelAction = () => {
    setConfirmAction(null);
  };

  const sourceLabel = activeSource === 'sarvam' ? t('aiSourceSarvam', 'Sarvam AI') : activeSource === 'rule-based-fallback' ? t('aiSourceFallback', 'Local fallback (labelled)') : activeSource === 'error' ? t('aiSourceError', 'Error') : '';

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-4">
      <div className="bg-[#10251F] rounded-3xl w-full max-w-2xl h-[92vh] max-h-[720px] shadow-2xl border border-[#244D3F] flex flex-col overflow-hidden animate-scale-in text-[#F4F8F5]">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#0B1713] via-[#10251F] to-[#0B1713] p-4 sm:p-5 text-white flex items-center justify-between border-b border-[#244D3F]">
          <div className="flex items-center gap-3">
            <div className="relative w-12 h-12 rounded-2xl bg-gradient-to-br from-[#2E8B57] to-[#1F6B41] border-2 border-[#F4B740]/60 flex items-center justify-center shadow-md">
              <Bot className="w-7 h-7 text-white" />
              <span className="absolute -bottom-1 -right-1 w-3.5 h-3.5 bg-[#64D995] border-2 border-[#10251F] rounded-full animate-pulse" />
            </div>

            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-black text-base sm:text-lg tracking-tight text-[#F4F8F5]">
                  {t('aiAssistantName')}
                </h3>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider shadow-xs ${
                  activeSource === 'sarvam' ? 'bg-[#F4B740] text-[#0B1713]' : 'bg-[#17332A] text-[#A9BDB1]'
                }`}>
                  {sourceLabel}
                </span>
              </div>
              <p className="text-xs text-[#A9BDB1] font-medium">
                {t('aiSubtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Assistant Language Pill */}
            <div className="flex items-center bg-[#17332A] rounded-xl p-0.5 border border-[#244D3F]">
              <button
                onClick={() => setLanguage('en')}
                className={`min-h-[44px] min-w-[44px] px-3 py-1.5 text-sm font-bold rounded-lg transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E8B57] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1713] ${
                  language === 'en' ? 'bg-[#2E8B57] text-white' : 'text-[#A9BDB1] hover:bg-[#244D3F]'
                }`}
              >
                EN
              </button>
              <button
                onClick={() => setLanguage('hi')}
                className={`min-h-[44px] min-w-[44px] px-3 py-1.5 text-sm font-bold rounded-lg transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E8B57] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1713] ${
                  language === 'hi' ? 'bg-[#2E8B57] text-white' : 'text-[#A9BDB1] hover:bg-[#244D3F]'
                }`}
              >
                हिं
              </button>
              <button
                onClick={() => setLanguage('kn')}
                className={`min-h-[44px] min-w-[44px] px-3 py-1.5 text-sm font-bold rounded-lg transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E8B57] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1713] ${
                  language === 'kn' ? 'bg-[#2E8B57] text-white' : 'text-[#A9BDB1] hover:bg-[#244D3F]'
                }`}
              >
                ಕನ್ನ
              </button>
            </div>

            <button
              onClick={() => {
                survamAiService.stopSpeaking();
                onClose();
              }}
              className="min-h-[44px] min-w-[44px] p-2 rounded-full text-[#A9BDB1] hover:text-[#F4F8F5] hover:bg-[#17332A] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E8B57] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1713]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* AI Source / Warning Bar */}
        {activeWarning && (
          <div className="bg-[#1D4033]/60 border border-[#F4B740]/40 rounded-xl p-2.5 mx-4 mb-2 flex items-start gap-2 text-xs text-[#F4B740]">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span className="font-medium leading-relaxed">{activeWarning}</span>
          </div>
        )}

        {/* Local AI Offline Badge */}
        <div className="bg-[#17332A] px-4 py-2 text-[11px] font-semibold text-[#64D995] border-b border-[#244D3F] flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#64D995]" />
            <span>{t('localAiNotice')}</span>
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={handleNewChat}
              className="min-h-[44px] flex items-center gap-1.5 text-sm font-bold text-[#64D995] hover:text-[#F4F8F5] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64D995] rounded-lg px-2"
            >
              <Plus className="w-3 h-3" />
              <span>{t('aiNewChat', 'New chat')}</span>
            </button>
            {isSpeaking && (
              <button
                onClick={handleStopSpeaking}
                className="min-h-[44px] flex items-center gap-1.5 text-sm font-bold text-[#E45B5B] hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E45B5B] rounded-lg px-2"
              >
                <VolumeX className="w-4 h-4" />
                <span>Mute Voice</span>
              </button>
            )}
          </div>
        </div>

        {/* Chat Messages Body */}
        <div className="flex-1 p-4 sm:p-5 overflow-y-auto space-y-3 bg-[#0B1713]/80">
          {/* Welcome greeting banner */}
          <div className="bg-[#17332A] rounded-2xl p-4 border border-[#244D3F] shadow-sm flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#10251F] border border-[#244D3F] text-[#F4B740] flex items-center justify-center flex-shrink-0 mt-0.5">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="text-xs sm:text-sm text-[#F4F8F5] leading-relaxed">
              <p className="font-extrabold text-[#64D995] mb-1">
                {t('survamAssistantTitle')}
              </p>
              <p className="text-[#A9BDB1]">
                {language === 'hi'
                  ? `नमस्ते ${farmerName} जी! FarmVeda में आपका पुनः स्वागत है। आज मैं आपके खेत की किस प्रकार सहायता कर सकता हूँ?`
                  : language === 'kn'
                  ? `ನಮಸ್ಕಾರ ${farmerName} ಅವರೇ! FarmVeda ಗೆ ಪುನಃ ಸುಸ್ವಾಗತ. ಇಂದು ನಿಮ್ಮ ಬೆಳೆಗಳ ಬಗ್ಗೆ ನಾನು ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?`
                  : `Welcome back, ${farmerName}! How can I help you with your farm today?`}
              </p>
            </div>
          </div>

          {/* Conversation history items */}
          {conversationHistory.map((msg, idx) => {
            const isSurvam = msg.sender === 'survam';
            return (
              <div
                key={idx}
                className={`flex items-start gap-2.5 ${
                  isSurvam ? 'justify-start' : 'justify-end'
                }`}
              >
                {isSurvam && (
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#2E8B57] to-[#1F6B41] text-white flex items-center justify-center flex-shrink-0 text-xs font-black shadow-md border border-[#64D995]/30">
                    S
                  </div>
                )}

                <div
                  className={`max-w-[82%] rounded-2xl p-3.5 text-xs sm:text-sm leading-relaxed shadow-sm ${
                    isSurvam
                      ? 'bg-[#17332A] text-[#F4F8F5] border border-[#244D3F] font-medium'
                      : 'bg-gradient-to-r from-[#2E8B57] to-[#1F6B41] text-white font-bold rounded-tr-none shadow-md'
                  }`}
                >
                  <p>{msg.text}</p>
                  <span
                    className={`block text-[10px] mt-1 ${
                      isSurvam ? 'text-[#A9BDB1]' : 'text-emerald-200'
                    }`}
                  >
                    {new Date(msg.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>

                {!isSurvam && (
                  <div className="w-8 h-8 rounded-xl bg-[#1D4033] border border-[#244D3F] text-[#64D995] flex items-center justify-center flex-shrink-0 text-xs font-bold shadow-sm">
                    <User className="w-4 h-4" />
                  </div>
                )}
              </div>
            );
          })}

          {isLoading && (
            <div className="flex items-start gap-2.5 justify-start">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#2E8B57] to-[#1F6B41] text-white flex items-center justify-center flex-shrink-0 text-xs font-black shadow-md border border-[#64D995]/30">
                S
              </div>
              <div className="max-w-[82%] rounded-2xl p-3.5 text-xs sm:text-sm leading-relaxed shadow-sm bg-[#17332A] text-[#F4F8F5] border border-[#244D3F] font-medium flex items-center gap-2">
                <Loader2 className="w-4 h-4" />
                <span>{t('aiTyping', 'Survam is thinking…')}</span>
              </div>
            </div>
          )}

          {/* Active Listening / Speaking animations */}
          <VoiceWaveform isListening={isListening} isSpeaking={isSpeaking} />

          <div ref={messagesEndRef} />
        </div>

        {/* Quick Suggestion Chips */}
        <div className="px-4 py-2.5 bg-[#10251F] border-t border-[#244D3F] overflow-x-auto scrollbar-none">
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="text-[11px] font-bold text-[#A9BDB1] mr-1 flex-shrink-0">
              {t('quickQuestions')}
            </span>
            {quickQuestions.map((q) => (
              <button
                key={q.id}
                onClick={() => handleQuery(q.text)}
                className="min-h-[44px] px-3 py-1.5 rounded-full bg-[#17332A] hover:bg-[#1D4033] border border-[#244D3F] text-[#64D995] text-xs font-bold transition-all active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E8B57] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1713]"
              >
                {q.text}
              </button>
            ))}
          </div>
        </div>

        {/* Action Confirmation Dialog */}
        {confirmAction && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="bg-[#17332A] rounded-3xl p-6 border border-[#244D3F] text-[#F4F8F5] max-w-md w-full shadow-2xl">
              <h4 className="font-black text-lg mb-2">
                {confirmAction.type === 'schedule' ? t('aiConfirmSchedule', 'Schedule Irrigation?') : t('aiConfirmSkip', 'Skip Irrigation?')}
              </h4>
              <p className="text-sm text-[#A9BDB1] mb-4">
                {t('aiConfirmDesc', 'This will update your FarmVeda records. Advisory only — no physical pump is controlled.')}
              </p>
              <div className="flex gap-2">
                <button
                  onClick={handleConfirmAction}
                  className="flex-1 py-2.5 rounded-xl bg-[#2E8B57] text-white font-bold text-sm hover:bg-[#359d63] transition-all cursor-pointer"
                >
                  {t('aiConfirmYes', 'Confirm')}
                </button>
                <button
                  onClick={handleCancelAction}
                  className="flex-1 py-2.5 rounded-xl bg-[#10251F] border border-[#244D3F] text-[#A9BDB1] font-bold text-sm hover:bg-[#1D4033] transition-all cursor-pointer"
                >
                  {t('aiConfirmNo', 'Cancel')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Bottom Interaction Area */}
        <div className="p-4 bg-[#10251F] border-t border-[#244D3F] flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={toggleListening}
              className={`flex-1 py-3.5 px-4 rounded-2xl font-black text-sm flex items-center justify-center gap-2.5 transition-all shadow-lg active:scale-95 min-h-[56px] cursor-pointer ${
                isListening
                  ? 'bg-[#E45B5B] text-white animate-pulse shadow-[#E45B5B]/30'
                  : 'bg-gradient-to-r from-[#2E8B57] to-[#1F6B41] hover:from-[#359d63] hover:to-[#247c4b] text-white shadow-[#2E8B57]/30'
              }`}
            >
              {isListening ? (
                <>
                  <MicOff className="w-6 h-6 animate-bounce" />
                  <span>{t('micStopListening')}</span>
                </>
              ) : (
                <>
                  <Mic className="w-6 h-6 text-[#F4B740]" />
                  <span>{t('micClickToSpeak')}</span>
                </>
              )}
            </button>
          </div>

          {/* Fallback Text Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleQuery(inputText);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={t('typeQuestionPlaceholder')}
              className="flex-1 px-4 py-3 rounded-2xl border border-[#244D3F] text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#64D995] bg-[#0B1713]/80 text-[#F4F8F5] placeholder-[#A9BDB1]/50"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isLoading}
              className="p-3 rounded-2xl bg-[#1D4033] hover:bg-[#244D3F] border border-[#244D3F] text-[#F4B740] disabled:opacity-40 transition-all flex items-center justify-center min-w-[48px] min-h-[48px] cursor-pointer"
            >
              {isLoading ? <Loader2 className="w-4 h-4" /> : <Send className="w-4 h-4" />}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
