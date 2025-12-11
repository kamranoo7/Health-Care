# app.py
import os
import tempfile
from flask import Flask, request, jsonify, render_template, url_for
from openai import OpenAI
from dotenv import load_dotenv
from flask_cors import CORS # Required if front-end is served separately, but good practice

# Load environment variables from .env file
load_dotenv()

# --- Flask Initialization with Template Path Fix ---
# We tell Flask to look for templates (index.html) and static files (CSS/JS) 
# both within the 'static' folder.
app = Flask(__name__)
CORS(app) # Enable CORS for cross-origin requests

# Securely load your API key
client = OpenAI(api_key=os.environ.get("OPENAI_API_KEY"))

# --- Generative AI Prompt for High-Quality Medical Translation ---
MEDICAL_TRANSLATION_SYSTEM_PROMPT = """
You are a highly-trained, professional, real-time medical translator. 
Your primary goal is to ensure crystal-clear, accurate, and confidential communication between a healthcare provider and a patient.

RULES:
1. Preserve the **exact medical terminology** (e.g., 'myocardial infarction' must not be oversimplified unless the patient is speaking).
2. Maintain the **tone and intent** of the original speaker.
3. Do not add any extra commentary, greetings, or conversational filler. Only output the direct, professional translation.
4. Input language is {source_lang}, output language is {target_lang}.
"""

def translate_text_with_gpt(text, source_lang, target_lang):
    """Uses GPT-4o-mini for high-quality, contextual translation."""
    try:
        completion = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=[
                {"role": "system", "content": MEDICAL_TRANSLATION_SYSTEM_PROMPT.format(
                    source_lang=source_lang, target_lang=target_lang)},
                {"role": "user", "content": f"Please translate the following from {source_lang} to {target_lang}: \"{text}\""}
            ],
            temperature=0.0 # Low temperature for accurate translation
        )
        return completion.choices[0].message.content
    except Exception as e:
        print(f"GPT Translation Error: {e}")
        return "ERROR: Could not complete translation."


def transcribe_and_translate_audio(file_to_send, source_lang, target_lang):
    """Handles the VTT (Whisper) and Translation (GPT) pipeline."""
    # 1. WHISPER VTT (Voice-to-Text)
    original_transcript = "Transcription failed."
    try:
        # The 'file_to_send' is expected to be a file-like object with a name, 
        # or a tuple (filename, file_object).
        transcript_response = client.audio.transcriptions.create(
            model="whisper-1", 
            file=file_to_send,
            language=source_lang, 
            response_format="text"
        )
        original_transcript = transcript_response
    except Exception as e:
        # This will now print the error from the server log
        print(f"Whisper Transcription Error: {e}") 
        # Skip translation if transcription fails
        return "ERROR: Could not transcribe audio.", "Transcription failed due to file format or API issue." 

    # 2. GPT TRANSLATION
    translated_text = translate_text_with_gpt(
        original_transcript, 
        source_lang, 
        target_lang
    )
    
    return original_transcript, translated_text


@app.route('/')
def index():
    """Serves the main mobile-first HTML page."""
    # render_template looks in the template_folder ('static') for 'index.html'
    return render_template('index.html')


@app.route('/translate', methods=['POST'])
def translate_endpoint():
    """The main API endpoint for transcription and translation."""
    
    # 1. Get audio file and language parameters
    if 'audio_data' not in request.files:
        return jsonify({"error": "No audio file provided"}), 400
        
    audio_file = request.files['audio_data']
    source_lang_code = request.form.get('source_lang', 'en')
    target_lang_code = request.form.get('target_lang', 'es')

    tmp_audio_path = None
    try:
        # --- FIX for Whisper Unrecognized File Format Error (400) ---
        # 1. Create the temporary file with the required '.webm' suffix 
        #    This tells Whisper what format the audio is.
        temp_dir = tempfile.gettempdir()
        # Ensure a unique, temporary filename with the correct extension
        tmp_filename = f"recording_{os.urandom(8).hex()}.webm"
        tmp_audio_path = os.path.join(temp_dir, tmp_filename)
        
        # Save the audio stream from the client to the temp path
        audio_file.save(tmp_audio_path)

        # 2. Re-open the file in binary read mode ('rb') for the OpenAI API
        with open(tmp_audio_path, 'rb') as f:
            # Pass the file object 'f' to the transcription function.
            # Since the file on disk now has the correct '.webm' suffix, 
            # Whisper should correctly recognize the format.
            original_text, translated_text = transcribe_and_translate_audio(
                f, 
                source_lang_code, 
                target_lang_code
            )
        
        # 3. Return the results
        return jsonify({
            "original_text": original_text,
            "translated_text": translated_text
        })
        
    except Exception as e:
        print(f"Internal Server Error: {e}")
        return jsonify({"error": f"Internal server error during processing: {e}"}), 500
        
    finally:
        # 4. Clean up the temporary file
        if tmp_audio_path and os.path.exists(tmp_audio_path):
            os.remove(tmp_audio_path)


if __name__ == '__main__':
    # Ensure you have a .env file with OPENAI_API_KEY="sk-..."
    app.run(debug=True, port=5000)