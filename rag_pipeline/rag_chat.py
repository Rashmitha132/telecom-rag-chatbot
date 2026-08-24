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
            f"[Source: {c.metadata.get('file_name')}]\n{c.text}"
            for c in retrieved_chunks
        )
        context_parts.append(f"### Technical Documentation:\n{docs_text}")

    # 2. LDD Report Site Answers (when enabled)
    if answers:
        answers_text = "\n".join(f"- {k}: {v}" for k, v in answers.items() if v)
        if answers_text:
            context_parts.append(f"### Site LDD Questionnaire Data:\n{answers_text}")

    # 3. Additional User Q&A (when enabled)
    if additional_qa:
        qa_text = "\n".join(f"Q: {getattr(q, 'question', q.get('question', ''))}\nA: {getattr(q, 'answer', q.get('answer', ''))}" for q in additional_qa)
        if qa_text:
            context_parts.append(f"### Additional User Q&A:\n{qa_text}")

    context_text = "\n\n".join(context_parts) if context_parts else "No specific documents found."

    style_instruction = "Provide a clear, balanced response with structured explanations."
    if response_style == "concise":
        style_instruction = "Keep your answer very concise, direct, and brief."
    elif response_style == "detailed":
        style_instruction = "Provide an in-depth, thorough, and highly detailed response with complete explanations."

    prompt = f"""You are a helpful assistant that explains Nokia's ABC testing frameworks (MT, SAF, FAF) and site LDD reports. Answer the question using the context below.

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


def ask_lm_studio(prompt, model=None, temperature=0.7):
    lm_model = MODEL_NAME_MAP.get(model, "llama-3.2-3b-instruct") if model else "llama-3.2-3b-instruct"
    try:
        temp = float(temperature) if temperature is not None else 0.7
    except (ValueError, TypeError):
        temp = 0.7

    response = requests.post(
        LM_STUDIO_URL,
        json={
            "model": lm_model,
            "messages": [{"role": "user", "content": prompt}],
            "temperature": temp,
        },
        timeout=120,
    )
    if not response.ok:
        print(f"\n[LM Studio error {response.status_code}]: {response.text}\n")
    response.raise_for_status()
    return response.json()["choices"][0]["message"]["content"]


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