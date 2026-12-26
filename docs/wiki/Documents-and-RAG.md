# Documents and RAG

> Learners upload their own study material (PDF or TXT) on `/documents`. Lingaru extracts the text, splits it into chunks, embeds each chunk with Gemini, and stores it. On later default-conversation turns the assistant retrieves the most similar excerpts and answers with them as reference (retrieval-augmented generation).

**Code:** `backend/apps/documents/`, `backend/services/rag/` · **Spec:** [specs/documents-rag.md](../specs/documents-rag.md)

## Overview

```mermaid
flowchart LR
    subgraph Ingest ["Upload (Celery task documents.process_document)"]
      U[POST /api/documents/upload/] --> D[(Document)]
      D --> E[extract_text<br/>PyPDF2 or UTF-8]
      E --> C[chunk_text<br/>2000 chars, 200 overlap]
      C --> M[GeminiEmbedder.embed_batch<br/>gemini-embedding-2, 768 dims, 100 per call]
      M --> K[(DocumentChunk.embedding<br/>JSON list of floats)]
    end
    subgraph Retrieve ["Chat turn (chat engine, mode=conversation, no agent, no picture)"]
      Q[user message] --> QE[embed_query]
      K --> R[cosine similarity in Python<br/>top 5, min 0.3]
      QE --> R
      R --> F["documents section in the composed prompt"]
    end
```

## Key concepts

| Term | Meaning |
|---|---|
| Document | One uploaded file owned by a user, with a `processed` flag and an optional `processing_error`. |
| Chunk | A fixed-size character window of the extracted text, plus its embedding vector. |
| Embedding | A Gemini `gemini-embedding-2` vector of `GEMINI_EMBEDDING_DIMENSIONS` (768) floats. Documents use task type `RETRIEVAL_DOCUMENT` and queries use `RETRIEVAL_QUERY`. Each chunk records the model in `embedding_model`; chunks from before the field are labelled `models/text-embedding-004` (retired). |
| Context | Up to `RAG_TOP_K` excerpts formatted as `[Excerpt i from "<title>"]:\n<content>`, joined by blank lines. The chat prompt keeps the whole excerpts that fit `CHAT_DOCUMENTS_MAX_TOKENS` (1600), most relevant first. |
| `rag_used` | Boolean in the chat response. True when context was injected for this turn. |

## How it works

### Upload and processing

1. `POST /api/documents/upload/` (multipart `file`, `title`). The serializer accepts `.pdf` and `.txt` and derives `file_type` from the extension.
2. A `Document` row is created (file stored under `documents/`).
3. `process_document_task.delay(document.id)` is queued (`apps/documents/tasks.py`). If queueing raises (for example the broker is unreachable), the view runs `process_document` synchronously and logs any failure.
4. The response is 201 with the serialized document. It usually shows `processed=false` and `chunk_count=0` because processing is asynchronous.

`services/rag/pipeline.py::process_document(document_id)` then runs these steps:

| Step | Detail |
|---|---|
| Extract | `services/rag/extractor.py`: TXT is read and decoded as UTF-8 (1 page). PDF uses `PyPDF2.PdfReader`, extracting text page by page and joining pages with blank lines. `page_count` is the number of PDF pages. |
| Empty text | Sets `processed=True` with `processing_error="No text could be extracted from the file."` |
| Chunk | `services/rag/chunker.py::chunk_text(text, 2000, 200)`. Fixed character windows with a step of 1800, so chunks are not aligned to sentences. |
| Embed | `GeminiEmbedder.embed_batch` in batches of 100 texts. |
| Store | `DocumentChunk.objects.bulk_create(...)` with `chunk_index`. `page_number` is left null. |
| Success | `processed=True`, `processing_error=None`. |
| Failure | `processed=False`, `processing_error=str(exc)` (the API sends "The document could not be read." instead), and the exception is re-raised (the Celery task fails). |

### Retrieval in chat

`services/rag/context.py::retrieve_context_for_query(user_id, query)` is called by the chat engine (`apps/assistant/engine.py`), for typed and spoken messages on the web and on Telegram, only when `mode == "conversation"`, **no agent** is selected and no picture was sent:

1. If the user has no processed chunks with embeddings, return `None`. No API call is made.
2. Embed the query (`embed_query`). On failure, log an error and return `None`.
3. Load every chunk for the user (`id, content, embedding, document__title`) into memory.
4. `services/rag/retriever.py::rank_chunks`: pure-Python cosine similarity. Keep chunks with similarity ≥ `RAG_MIN_SIMILARITY`, sort descending, take the top `RAG_TOP_K`.
5. Format the excerpts and return them, or `None` if nothing qualifies.

The engine passes the excerpts to `compose_system_prompt`, which adds them as a delimited documents section after the tutor prompt and the block instruction and before the agentic footer, and sets `rag_used=True`. Nothing else in the prompt is replaced. Any exception in retrieval is caught and the prompt is composed without documents.

### Other endpoints

| Method + path | Behaviour |
|---|---|
| `GET /api/documents/` | The user's documents, newest first, paginated (20 per page), with `chunk_count`. |
| `DELETE /api/documents/<id>/` | Deletes the document and its chunks (cascade). Returns 204, or 404 if not owned. |
| `GET /api/documents/<id>/chunks/` | The chunks of one of the user's documents (`id, content, chunk_index, page_number`), paginated. Intended for debugging. |

## Data model

| Model | Table | Purpose | Key fields |
|---|---|---|---|
| `Document` | `documents_document` | Uploaded file | `user`, `title` (300), `file` (`documents/`), `file_type` (`pdf`/`txt`), `page_count`, `uploaded_at`, `processed`, `processing_error`. Ordering `-uploaded_at`. |
| `DocumentChunk` | `documents_chunk` | Text window + vector | `document` (CASCADE), `content`, `chunk_index`, `page_number` (nullable, unused), `embedding` (JSON list, default `[]`). Ordering `chunk_index`. |

Both are registered in admin.

## Configuration

| Setting | Default | Used by |
|---|---|---|
| `GEMINI_API_KEY` | | Embeddings (required for both ingest and retrieval) |
| `GEMINI_EMBEDDING_MODEL` | `models/gemini-embedding-2` | `embedder.py`, `pipeline.py`, `context.py` |
| `GEMINI_EMBEDDING_DIMENSIONS` | `768` | `embedder.py` |
| `RAG_QUERY_TIMEOUT_SECONDS` | 5 | `embedder.py`: how long a chat question waits for its vector |
| `RAG_TOP_K` | 5 | retrieval |
| `RAG_MIN_SIMILARITY` | 0.3 | retrieval |
| `RAG_CHUNK_SIZE` / `RAG_CHUNK_OVERLAP` | 2000 / 200 | **not read**: the pipeline hard-codes 2000/200 |
| `CELERY_BROKER_URL` | `REDIS_URL` | async processing (`CELERY_TASK_ALWAYS_EAGER=True` in `local.py`) |

## Working on it

- **Tests:**
  - `apps/documents/tests/`: models and views (upload, list, delete, ownership).
  - `services/rag/tests/`: chunker, extractor, retriever, context, pipeline, embedder.
  - `apps/assistant/tests/test_chat_rag.py`
- Run the service tests explicitly: `python -m pytest services/rag`. They are outside `pytest.ini`'s `testpaths`.
- Upload tests run noticeably slower when no broker is reachable, because `.delay()` retries the connection before the view falls back to synchronous processing. Setting `CELERY_TASK_ALWAYS_EAGER=True` in test settings avoids this.
- **Reprocess a document:** call `process_document(id)`. It replaces the document's chunks in one transaction, after the new embeddings succeed; a failed run keeps the old chunks.
- **Changing the embedding model:** vectors from two models are not comparable. Retrieval compares only chunks of the current model, so older chunks (including the `text-embedding-004` ones) give no context until re-embedded.
- **Re-embedding old documents:** run `python manage.py reembed_documents --dry-run` to count the documents with chunks from another model (or a blank `embedding_model`), then `python manage.py reembed_documents` to re-process them one at a time. Options: `--limit N`, `--user <id>`. A failing document is skipped; the command prints the counts and the failed ids, and logs ids only, never titles or text.

## Known gaps

- `services/rag/tests/test_embedder.py` mocks the old `google.generativeai` module API, while the code uses `genai.Client`. Its 3 tests fail, and this goes unnoticed because `services/` is outside `testpaths`.
- Retrieval loads every chunk and its embedding into Python on each conversation turn and does brute-force cosine. There is no vector index (pgvector would fit since Postgres is the DB).
- Every conversation turn for users with documents makes a query-embedding API call, even for greetings.
- The similarity threshold (0.3) is permissive, so excerpts (up to about 10k chars) are injected on most turns.
- Chunking ignores the `RAG_CHUNK_*` settings, splits mid-word or mid-sentence, does not record page numbers, and does not guard against `overlap >= chunk_size`.
- Re-running `process_document` duplicates chunks.
- TXT files that are not UTF-8 fail to process.
- Deleting a document does not delete the stored file.
- PyPDF2 is deprecated in favour of `pypdf`.
- If embedding fails, retrieval silently returns no context.
