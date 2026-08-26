"""
rag_chat.py
-----------
The core Task 2 logic: given a user question, retrieve relevant chunks from
ChromaDB, then send both the question AND the retrieved context to your
local LLM (via LM Studio) so it answers grounded in MT/SAF/FAF docs instead
of guessing.

This is a CLI test version. Once this works, the same retrieve() +
build_prompt() logic gets moved into your FastAPI backend and called from
your React/HTML frontend instead of this terminal loop.

Prerequisites:
    - LM Studio running locally with the server started on port 1234
      (same as your Task 1 setup)
    - ingest.py already run at least once (so chroma_db/ exists)

Usage:
    python rag_chat.py
"""

import requests
import chromadb
from llama_index.core import VectorStoreIndex, Settings
from llama_index.embeddings.huggingface import HuggingFaceEmbedding
from llama_index.vector_stores.chroma import ChromaVectorStore

CHROMA_DIR = "chroma_db"
COLLECTION_NAME = "nokia_testing_docs"
LM_STUDIO_URL = "http://localhost:1234/v1/chat/completions"


def load_retriever():
    Settings.embed_model = HuggingFaceEmbedding(model_name="BAAI/bge-small-en-v1.5")
    Settings.llm = None

    chroma_client = chromadb.PersistentClient(path=CHROMA_DIR)
    chroma_collection = chroma_client.get_collection(COLLECTION_NAME)
    vector_store = ChromaVectorStore(chroma_collection=chroma_collection)
    index = VectorStoreIndex.from_vector_store(vector_store)
    return index.as_retriever(similarity_top_k=3)


def build_prompt(question, retrieved_chunks, answers=None, additional_qa=None, response_style="balanced"):
    context_parts = []

    # 1. Retrieved technical documentation chunks
    if retrieved_chunks:
        docs_text = "\n\n".join(
            f"[Source: {getattr(c, 'metadata', {}).get('file_name', 'Doc')}]\n{getattr(c, 'text', str(c))[:600]}"
            for c in (retrieved_chunks[:2] if isinstance(retrieved_chunks, list) else [])
        )
        if docs_text:
            context_parts.append(f"### Technical Documentation:\n{docs_text}")

    # 2. LDD Report Site Answers (when enabled)
    has_valid_answers = False
    if answers:
        valid_pairs = [f"- {k}: {v}" for k, v in answers.items() if v]
        if len(valid_pairs) >= 3:
            has_valid_answers = True
            context_parts.append(f"### Site LDD Questionnaire Data:\n" + "\n".join(valid_pairs))

    # 3. Additional User Q&A (when enabled)
    if additional_qa:
        qa_text = "\n".join(f"Q: {getattr(q, 'question', q.get('question', ''))}\nA: {getattr(q, 'answer', q.get('answer', ''))}" for q in additional_qa)
        if qa_text:
            context_parts.append(f"### Additional User Q&A:\n{qa_text}")

    context_text = "\n\n".join(context_parts) if context_parts else "No site-specific LDD questionnaire answers or documents available."

    style_instruction = "Provide a clear, balanced response with structured explanations."
    if response_style == "concise":
        style_instruction = "Keep your answer very concise, direct, and brief."
    elif response_style == "detailed":
        style_instruction = "Provide an in-depth, thorough, and highly detailed response with complete explanations."

    prompt = f"""You are the Nokia ABC Testing & Telecom Assistant. Follow these strict instructions:

1. Basic Greetings & General Chat: Respond politely to greetings (hello, hi, who are you, what can you do). Explain that you are the specialized Nokia ABC Testing Assistant for MT, SAF, FAF testing frameworks and LDD report automation.
2. Telecom & Testing Questions: Answer technical questions about Manual Testing (MT), Sanity Automation Framework (SAF), Full Automation Framework (FAF/FAFCNF), 5G SA/NSA testbed architectures, UE requirements, and AnyCloud/CaaS resources accurately using the provided context. If the user asks about ONE specific framework (e.g. "What is FAF?" or "What is MT?"), answer ONLY about that requested framework. Do NOT explain all three frameworks unless the user specifically asks to compare, differentiate, or asks about all 3.
3. Report-Specific Questions: When questionnaire data exists in the context above, answer questions about the site's report thoroughly, clearly, and in detail. Reference the exact configured values (e.g. subnets, IP allocations, pod compute quotas, subscriber profiles, system type, or tenant namespaces), explain their technical engineering purpose, and describe their role in MT/SAF/FAF test execution. If no completed questionnaire data exists in the context and the user asks about custom report values, explicitly state: "To answer specific questions about your site's LDD report configuration, please complete the questionnaire first in the Questionnaire tab or generate an LDD report."
4. Off-Topic Guardrail: If the question is completely off-track or unrelated to telecom, 5G networking, software testing, or LDD configurations (e.g., food recipes, celebrities, movies, non-telecom coding, general trivia), politely decline: "I am the Nokia ABC Testing Assistant. I specialize strictly in telecom testing frameworks (MT, SAF, FAF) and LDD report automation. I cannot answer unrelated questions. Please ask a question related to telecom testing or LDD configurations."

Style instruction: {style_instruction}

Context:
{context_text}

Question: {question}

Answer:"""
    return prompt


MODEL_NAME_MAP = {
    "Llama 3.2": "llama-3.2-3b-instruct",
    "Llama 3.1": "llama-3.1-8b-instruct",
    "Mistral 7B": "mistral-7b-instruct-v0.3",
    "Qwen 2.5": "qwen2.5-7b-instruct",
}


def get_active_lm_model():
    """Query LM Studio to find which model is currently loaded in memory."""
    for host in ("http://127.0.0.1:1234", "http://localhost:1234"):
        try:
            r = requests.get(f"{host}/v1/models", timeout=2)
            if r.ok:
                models = [m["id"] for m in r.json().get("data", []) if "embed" not in m.get("id", "").lower()]
                if models:
                    return models[0]
        except Exception:
            continue
    return "llama-3.2-3b-instruct"


def ask_lm_studio(prompt, model=None, temperature=0.7):
    # Determine the model loaded in LM Studio
    active_model = get_active_lm_model()
    preferred = MODEL_NAME_MAP.get(model) if model else None
    
    # If the user-selected model matches what's loaded, use it; otherwise use whatever is actively loaded
    lm_model = preferred if (preferred and preferred == active_model) else active_model

    try:
        temp = float(temperature) if temperature is not None else 0.7
    except (ValueError, TypeError):
        temp = 0.7

    payload = {
        "model": lm_model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": temp,
        "max_tokens": 350,
    }

    last_err = None
    for url in ("http://127.0.0.1:1234/v1/chat/completions", "http://localhost:1234/v1/chat/completions"):
        try:
            response = requests.post(url, json=payload, timeout=45)
            if response.status_code == 404 or (not response.ok and "model" in response.text.lower()):
                payload["model"] = active_model
                response = requests.post(url, json=payload, timeout=45)
            if response.ok:
                return response.json()["choices"][0]["message"]["content"].strip()
            else:
                last_err = f"LM Studio HTTP {response.status_code}: {response.text}"
        except Exception as e:
            last_err = str(e)
            continue

    raise RuntimeError(f"Could not get response from LM Studio: {last_err}")



def main():
    retriever = load_retriever()
    print("RAG chatbot ready. Type a question (or 'quit' to exit).\n")

    while True:
        question = input("You: ").strip()
        if question.lower() in ("quit", "exit"):
            break
        if not question:
            continue

        chunks = retriever.retrieve(question)
        prompt = build_prompt(question, chunks)

        try:
            answer = ask_lm_studio(prompt)
        except requests.exceptions.ConnectionError:
            print("\n[Error] Couldn't reach LM Studio at "
                  f"{LM_STUDIO_URL}. Make sure LM Studio's local server "
                  "is running (same setup as Task 1).\n")
            continue

        print(f"\nBot: {answer}\n")


if __name__ == "__main__":
    main()