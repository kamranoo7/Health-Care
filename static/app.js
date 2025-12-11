// static/app.js
document.addEventListener('DOMContentLoaded', () => {
    const recordButton = document.getElementById('record-button');
    const speakButton = document.getElementById('speak-button');
    const originalTranscript = document.getElementById('original-transcript');
    const translatedTranscript = document.getElementById('translated-transcript');
    const statusMessage = document.getElementById('status-message');
    const sourceLangSelect = document.getElementById('source-lang');
    const targetLangSelect = document.getElementById('target-lang');
    const originalLangLabel = document.getElementById('original-lang-label');
    const translatedLangLabel = document.getElementById('translated-lang-label');
    const translatedTextContent = document.getElementById('translated-text-content'); // <-- NEW SELECTION

    let isRecording = false;
    let mediaRecorder;
    let audioChunks = [];
    let audioStream;

    // Update Language Labels
    function updateLangLabels() {
        originalLangLabel.textContent = sourceLangSelect.options[sourceLangSelect.selectedIndex].text.toUpperCase();
        translatedLangLabel.textContent = targetLangSelect.options[targetLangSelect.selectedIndex].text.toUpperCase();
    }
    sourceLangSelect.addEventListener('change', updateLangLabels);
    targetLangSelect.addEventListener('change', updateLangLabels);
    updateLangLabels(); 

    // --- Status and UI Helpers ---
    function setStatus(message, type = 'pending') {
        statusMessage.textContent = message;
        statusMessage.className = `status-message status-${type}`;
    }

    function toggleRecordingState(recording) {
        isRecording = recording;
        recordButton.classList.toggle('recording', recording);
        recordButton.innerHTML = recording ? '<span id="record-text">Stop Recording</span>' : '<span id="record-text">Start Recording</span>';
        sourceLangSelect.disabled = recording;
        targetLangSelect.disabled = recording;
    }

    // --- Audio Recording Logic ---
    async function startRecording() {
        try {
            audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            mediaRecorder = new MediaRecorder(audioStream, { mimeType: 'audio/webm' });

            audioChunks = [];
            mediaRecorder.ondataavailable = event => {
                audioChunks.push(event.data);
            };

            mediaRecorder.onstop = uploadAudio;
            mediaRecorder.start();

            toggleRecordingState(true);
            setStatus('Recording... Click again to stop and translate.', 'error');
            originalTranscript.innerHTML = '<p class="status-pending">Listening...</p>';
            translatedTextContent.textContent = 'Waiting for translation...';
            speakButton.disabled = true;

        } catch (error) {
            console.error('Error accessing microphone:', error);
            setStatus('Error: Could not access microphone. Ensure permissions are granted.', 'error');
        }
    }

    function stopRecording() {
        if (mediaRecorder && mediaRecorder.state === 'recording') {
            mediaRecorder.stop();
            audioStream.getTracks().forEach(track => track.stop());
            toggleRecordingState(false);
            setStatus('Processing audio with Whisper and GPT...', 'pending');
        }
    }

    // --- API and Upload Logic ---
    async function uploadAudio() {
        const audioBlob = new Blob(audioChunks, { 'type': 'audio/webm' });
        const formData = new FormData();
        
        formData.append('audio_data', audioBlob, 'recording.webm');
        formData.append('source_lang', sourceLangSelect.value);
        formData.append('target_lang', targetLangSelect.value);

        try {
            const response = await fetch('/translate', { 
                method: 'POST',
                body: formData 
            });

            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(errorData.error || 'Network response was not ok');
            }

            const data = await response.json();
            
            // 1. Update Original Transcript
            originalTranscript.innerHTML = `<p>${data.original_text}</p>`;
            
            // 2. FIX: Update ONLY the text content of the dedicated paragraph element
            translatedTextContent.textContent = data.translated_text; 
            
            // 3. Enable the Speak button (which was preserved in the DOM)
            speakButton.disabled = false; 

            setStatus('Translation successful. Click "Speak" to hear it.', 'success');

        } catch (error) {
            console.error('Translation failed:', error);
            setStatus(`Error: ${error.message}. Please try again.`, 'error');
            originalTranscript.innerHTML = '<p>Error during transcription or translation.</p>';
            translatedTextContent.textContent = 'Error during transcription or translation.';
            speakButton.disabled = true;
        }
    }

    // --- Text-to-Speech (TTS) Logic ---
    function speakTranslatedText() {
        // Get text directly from the dedicated element
        const textToSpeak = translatedTextContent.textContent; 
        const synth = window.speechSynthesis;
        const targetLangCode = targetLangSelect.value;
        
        if (synth.speaking) {
            synth.cancel();
        }

        const utterance = new SpeechSynthesisUtterance(textToSpeak);
        
        const voices = synth.getVoices();
        const targetVoice = voices.find(voice => voice.lang.startsWith(targetLangCode));
        
        if (targetVoice) {
            utterance.voice = targetVoice;
        } else {
            utterance.lang = targetLangCode; 
        }

        synth.speak(utterance);
    }
    
    // --- Event Listeners ---
    recordButton.addEventListener('click', () => {
        if (isRecording) {
            stopRecording();
        } else {
            startRecording();
        }
    });

    // The listener is attached once on page load to the pre-existing button
    speakButton.addEventListener('click', speakTranslatedText);
});