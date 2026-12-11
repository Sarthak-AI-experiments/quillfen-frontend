"use client";

/** Admin: manage resume templates (jinja2 docx). */
import { useState } from "react";
import {
  Card, Button, Modal, Form, Input, App, Tag, Table, Switch, Upload, Alert, Tabs,
} from "antd";
import { PlusOutlined, UploadOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { resumeTemplateApi, resumeApi } from "@/lib/resume";
import type { ResumeTemplate } from "@/lib/types";
import { ClientTemplateMapping } from "./_ClientMapping";

interface UnifiedRow {
  rowKey: string;        // unique across types
  type: "html" | "docx";
  code: string;
  name: string;
  category?: string | null;
  description?: string | null;
  active: boolean;
  // for docx editing only
  docx?: ResumeTemplate;
}

/** `embedded` — rendered inside the Resume Analyser hub, which already provides
 *  the PageHeader and body padding. */
export function ResumeTemplatesView({ embedded = false }: { embedded?: boolean } = {}) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ResumeTemplate | null>(null);
  const [previewing, setPreviewing] = useState<UnifiedRow | null>(null);
  const [tab, setTab] = useState("templates");

  const { data: docxList, isLoading: loadingDocx } = useQuery({
    queryKey: ["resume-templates", true],
    queryFn: () => resumeTemplateApi.list(true),
  });
  const { data: htmlList, isLoading: loadingHtml } = useQuery({
    queryKey: ["html-templates"],
    queryFn: () => resumeApi.listHtmlTemplates(),
  });

  const rows: UnifiedRow[] = [
    ...(htmlList || []).map((t) => ({
      rowKey: `html:${t.code}`,
      type: "html" as const,
      code: t.code,
      name: t.name,
      category: "html · live preview",
      description: t.description,
      active: true,
    })),
    ...(docxList || []).map((t) => ({
      rowKey: `docx:${t.id}`,
      type: "docx" as const,
      code: t.code,
      name: t.name,
      category: t.category,
      description: t.description,
      active: !!t.active,
      docx: t,
    })),
  ];

  function refetch() { qc.invalidateQueries({ queryKey: ["resume-templates"] }); }

  const newButton = (
    <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>New template</Button>
  );

  const templatesTab = (
    <>
      <Alert
        type="info" showIcon className="mb-3"
        message="Templates use Jinja2 syntax inside the docx — e.g. {{ name }}, {{ summary }}, {% for j in experience %}{{ j.company }}{% endfor %}."
        description="Available context: name, title, email, phone, location, summary, skills (list), experience (list of {company, title, start, end, location, bullets}), education, certifications, projects."
      />

      <Card>
        <Table<UnifiedRow>
          rowKey="rowKey" loading={loadingDocx || loadingHtml} pagination={false} size="middle"
          dataSource={rows}
          onRow={(r) => ({
            onClick: () => r.type === "docx" && r.docx ? setEditing(r.docx) : setPreviewing(r),
            style: { cursor: "pointer" },
          })}
          columns={[
            {
              title: "Type", dataIndex: "type", width: 90,
              render: (t: "html" | "docx") => (
                <Tag color={t === "html" ? "geekblue" : "default"}>{t.toUpperCase()}</Tag>
              ),
            },
            { title: "Code", dataIndex: "code", width: 140, render: (c) => <span className="font-mono text-xs">{c}</span> },
            { title: "Name", dataIndex: "name" },
            { title: "Category", dataIndex: "category", render: (c) => c ? <Tag>{c}</Tag> : "—" },
            { title: "Active", dataIndex: "active", width: 80, render: (a) => a ? <Tag color="green">on</Tag> : <Tag>off</Tag> },
          ]}
        />
      </Card>
    </>
  );

  return (
    <div className={embedded ? "" : "p-4 md:p-6 max-w-4xl mx-auto"}>
      {!embedded && (
        <h1 className="text-xl md:text-2xl font-semibold mb-3">Resume templates</h1>
      )}
      <Tabs
        activeKey={tab}
        onChange={setTab}
        tabBarExtraContent={{ right: tab === "templates" ? newButton : null }}
        items={[
          { key: "templates", label: "Templates", children: templatesTab },
          { key: "mapping", label: "Client mapping", children: <ClientTemplateMapping /> },
        ]}
      />
      <PreviewModal row={previewing} onClose={() => setPreviewing(null)} />

      <FormModal
        open={creating || !!editing}
        record={editing}
        onClose={() => { setCreating(false); setEditing(null); }}
        onSaved={() => { refetch(); message.success("Saved"); }}
      />
    </div>
  );
}

function FormModal({ open, record, onClose, onSaved }: {
  open: boolean; record: ResumeTemplate | null; onClose: () => void; onSaved: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const [s3Key, setS3Key] = useState<string | undefined>(record?.s3_key);
  const [filename, setFilename] = useState<string | undefined>(record?.filename);

  async function uploadFile(file: File): Promise<boolean> {
    if (!file.name.toLowerCase().endsWith(".docx")) {
      message.error("Template must be a .docx file");
      return false;
    }
    try {
      const presign = await api.post<{ upload_url: string; s3_key: string; headers: Record<string, string> }>(
        "/uploads/presign", { filename: file.name, content_type: file.type },
      );
      const r = await fetch(presign.upload_url, { method: "PUT", headers: presign.headers, body: file });
      if (!r.ok) throw new Error("Upload to S3 failed");
      setS3Key(presign.s3_key);
      setFilename(file.name);
      message.success("Uploaded");
    } catch (e) {
      message.error((e as Error).message);
    }
    return false;
  }

  async function submit() {
    try {
      const v = await form.validateFields();
      setSubmitting(true);
      if (record) {
        await resumeTemplateApi.update(record.id, v);
      } else {
        if (!s3Key || !filename) { message.error("Upload a .docx file first"); return; }
        await resumeTemplateApi.create({ ...v, s3_key: s3Key, filename });
      }
      onSaved();
      onClose();
      form.resetFields();
      setS3Key(undefined); setFilename(undefined);
    } catch (e) {
      const err = e as { errorFields?: unknown; message?: string };
      if (!err.errorFields) message.error(err.message || "Failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onCancel={onClose} onOk={submit} confirmLoading={submitting}
      title={record ? `Edit ${record.name}` : "New resume template"} destroyOnHidden width={520}>
      <Form form={form} layout="vertical" initialValues={record || { active: true }}>
        <div className="grid grid-cols-2 gap-3">
          <Form.Item name="code" label="Code" rules={[{ required: true }]}>
            <Input disabled={!!record} placeholder="e.g. data-eng-v1" />
          </Form.Item>
          <Form.Item name="name" label="Name" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="category" label="Category"><Input placeholder="backend / frontend / data / general" /></Form.Item>
          <Form.Item name="active" label="Active" valuePropName="checked"><Switch /></Form.Item>
        </div>
        <Form.Item name="description" label="Description"><Input.TextArea rows={2} /></Form.Item>
        {!record && (
          <Form.Item label=".docx template">
            <Upload beforeUpload={uploadFile} showUploadList={false} maxCount={1} accept=".docx">
              <Button icon={<UploadOutlined />}>{filename ? "Replace" : "Upload .docx"}</Button>
            </Upload>
            {filename && <span className="ml-2 text-sm text-ink-2">{filename}</span>}
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
}

const SAMPLE_RESUME = {
  name: "MEHUL",
  title: "Data Platform Engineer",
  headline_skills: "Python, AWS, Docker/K8s, CI/CD, AI/ML Pipelines",
  years_experience: "4 Years",
  summary_bullets: [
    "4 years of experience transitioning from backend/software engineering into data and AI platform engineering, building production-grade systems across healthcare, fintech, and SaaS platforms — including large-scale data migration pipelines and end-to-end ML/AI systems from ingestion to deployment and monitoring.",
    "Strong software engineering fundamentals in Python, with hands-on experience building distributed, fault-tolerant data pipelines (Celery-based parallel/dispatch-worker processing at scale) — architecturally the same distributed-systems thinking required for Spark/PySpark-based data platform workloads.",
    "Hands-on experience with AWS cloud infrastructure (EC2, S3, Lambda, SageMaker, Bedrock, CloudWatch, IAM) and Docker/Kubernetes for containerized, scalable infrastructure, with CI/CD pipeline experience using Jenkins.",
    "Experience building production ETL-style pipelines with schema mapping, upsert-based ingestion, versioned/idempotent jobs, and multi-tenant data isolation — core data-platform patterns transferable to Databricks/PySpark and Delta Lake/lakehouse architectures.",
    "Strong SQL skills across MySQL, PostgreSQL, and SQLite for large-scale data validation, transformation, and reconciliation, with experience designing REST APIs and microservices (FastAPI, Flask) that expose platform and ML services to production consumers.",
    "Experience with event-driven and asynchronous processing (Celery, Redis, WebSockets) reflecting the same architectural thinking required for Kafka-based streaming platforms, and cron-based job scheduling transferable to Airflow DAG orchestration.",
    "Direct hands-on experience enabling production-ready AI/ML pipelines — fine-tuning and deploying LLMs (LLaMA, DeepSeek), building RAG systems with vector databases (ChromaDB, Pinecone), and orchestrating multi-agent systems (LangChain, LangGraph, Strands) — strong GenAI/LLM exposure directly relevant to modern AI platform infrastructure.",
    "Comfortable owning platform observability (AWS CloudWatch job monitoring and alerting) and thinks like a software engineer when solving data/AI infrastructure problems, writing clean, production-quality, well-tested code.",
    "Collaborates effectively with cross-functional engineering and ML teams to translate business requirements into scalable, reliable platform solutions.",
  ],
  skills_grouped: [
    { label: "Languages", value: "Python" },
    { label: "Distributed Systems & Data Processing", value: "Distributed/parallel task processing (Celery dispatch-worker architecture) — concepts transferable to PySpark/Spark and Databricks-based data platform workloads" },
    { label: "Cloud & Infrastructure", value: "AWS (EC2, S3, Lambda, SageMaker, Bedrock, CloudWatch, IAM), Docker, Kubernetes — infrastructure fundamentals transferable to platform-engineering ownership" },
    { label: "Streaming & Orchestration", value: "Event-driven & async processing (Celery, Redis, WebSockets — concepts transferable to Kafka streaming), cron-based job scheduling (transferable to Airflow DAG orchestration)" },
    { label: "IaC & Platform Tooling", value: "CI/CD pipeline design (Jenkins), containerized deployment patterns — working exposure to Terraform/IaC and ArgoCD-style GitOps principles" },
    { label: "Frameworks", value: "TensorFlow, PyTorch, Hugging Face Transformers, Django, Flask, FastAPI, LangChain, JAX" },
    { label: "Agentic AI Frameworks", value: "LangChain, LangGraph, Strands, Agentic AI, Prompt Engineering, Chain-of-Thought (CoT)" },
    { label: "AI/ML Tools", value: "OpenAI (GPT-3.5, GPT-4), AWS Bedrock (Claude, Titan, LLaMA), AWS SageMaker, DALL-E, MidJourney, Retrieval-Augmented Generation (RAG), Hugging Face Transformers, Scikit-learn, Keras, Pandas, MLOps fundamentals (model deployment, monitoring)" },
    { label: "Machine Learning & NLP", value: "LLM fine-tuning and optimization, model development, training, and deployment, sentiment analysis, Named Entity Recognition (NER), text classification, LLM evaluation using Hugging Face" },
    { label: "Data Engineering & ETL", value: "Large-scale Data Migration, Schema Mapping & Type Casting, Upsert-based Ingestion, Multi-tenant Parallel Processing, Data Validation & Reconciliation, Cross-database Joins & Enrichment" },
    { label: "Web Stacks", value: "FastAPI, BeautifulSoup, Scrapy, AWS (EC2, S3, Lambda, SageMaker, Bedrock), GCP" },
    { label: "DevOps / Containerization", value: "Docker, Kubernetes, Jenkins CI/CD pipelines" },
    { label: "Database Design", value: "MySQL, PostgreSQL, MongoDB, SQLite, VectorDB" },
    { label: "Practices", value: "Vibe Coding, Spec-Driven Development (SDD), Agile" },
  ],
  experience: [
    {
      company: "StrideStrong",
      start: "Jul 2025",
      summary: "StrideStrong is a mobile-first, voice-enabled fitness and wellness application tailored for older adults and individuals with mobility or balance challenges. The platform leverages advanced Computer Vision, Object Detection, and Image Processing techniques to analyze user movements during workouts.",
      tech: ["Agentic AI", "LangGraph", "Strands", "Computer Vision", "YOLOv8n-Pose", "MediaPipe", "Image Processing", "Python", "WebRTC", "LiveKit", "FastAPI", "REST APIs", "AWS Bedrock", "Docker", "Git"],
      bullets: [
        "Designed and developed computer vision pipelines for real-time workout analysis using pose estimation and object detection.",
        "Integrated YOLOv8n-Pose and MediaPipe for accurate posture detection, joint tracking, and movement analysis.",
        "Applied preprocessing techniques such as normalization, resizing, and filtering to improve inference accuracy.",
        "Built AI modules to detect incorrect posture and unsafe movements during exercises.",
        "Generated real-time feedback and corrective coaching cues based on pose analysis.",
        "Integrated vision outputs with PAX AI Assistant, orchestrated using LangGraph and Strands, for conversational and voice-based coaching.",
        "Evaluated AWS Bedrock-hosted models to compare coaching-response quality and latency for the PAX AI Assistant.",
        "Implemented WebRTC-based LiveKit communication for low-latency multi-agent interaction.",
        "Used fitness assessment data to personalize exercise plans dynamically.",
        "Ensured compliance with privacy standards including HIPAA.",
        "Collaborated with cross-functional teams to align AI logic with clinical and UX requirements.",
      ],
    },
    {
      company: "Quivio CRM Migration",
      start: "Oct 2024", end: "Jun 2025",
      summary: "Designed and implemented a scalable, AI-enhanced data migration system to transfer CRM data from on-premise MySQL (POS systems) to cloud-based PostgreSQL databases. The platform supports large-scale, multi-tenant migrations with parallel processing, automated scheduling, and intelligent data transformation — architecturally the closest analog in this portfolio to a distributed big-data ingestion/orchestration pipeline.",
      tech: ["Python", "FastAPI", "Celery", "Redis", "PostgreSQL", "MySQL", "Pandas", "NumPy", "Docker"],
      bullets: [
        "Developed end-to-end data migration pipelines from MySQL to PostgreSQL, handling 30+ CRM tables including customers, transactions, memberships, and loyalty data.",
        "Built an asynchronous, distributed task processing system using Celery with retry and fault tolerance, using a dispatch-worker architecture to split large migrations into parallel subtasks — the same distributed-processing pattern PySpark applies at cluster scale.",
        "Designed paginated data migration for handling large historical datasets efficiently.",
        "Created RESTful APIs using FastAPI to trigger and manage table-level and tenant-level migrations.",
        "Enabled bulk back-sync operations with support for concurrent multi-tenant migrations.",
        "Built upsert-based data insertion with configurable conflict resolution strategies.",
        "Developed a data transformation layer using JSON-based schema mapping and type casting.",
        "Integrated cron-based scheduling for automated recurring data synchronization — conceptually equivalent to Airflow DAG scheduling for recurring ETL jobs.",
        "Implemented migration versioning to track completed jobs and avoid duplication.",
        "Added cache invalidation mechanisms (Redis) to maintain consistency across downstream services.",
        "Performed cross-database joins and data enrichment during migration (e.g., loyalty points, pricing, segmentation), applying the same data validation and reconciliation discipline required for enterprise big-data pipelines.",
      ],
    },
    {
      company: "Text-to-SQL Query Generation",
      start: "Apr 2024", end: "Sep 2024",
      summary: "Developed an intelligent API that converts natural language queries into optimized SQL statements. The system leverages advanced LLMs and transformer-based architectures to handle complex, nested, and multi-table queries efficiently.",
      tech: ["Python", "LLaMA 3 SQL Coder", "DeepSeek R1", "PyTorch", "PEFT", "FSDP", "ChromaDB", "RAG", "Prompt Engineering", "Chain-of-Thought (CoT)", "Flask"],
      bullets: [
        "Implemented natural language to SQL conversion using LLaMA 3 SQL Coder and DeepSeek R1.",
        "Fine-tuned transformer models using PyTorch with PEFT and FSDP for optimized training.",
        "Integrated ChromaDB to retrieve schema and historical query context efficiently.",
        "Designed RAG pipelines to enhance query generation with contextual information.",
        "Applied Chain-of-Thought reasoning to improve handling of complex queries.",
        "Developed robust prompt engineering strategies to increase accuracy.",
        "Optimized SQL queries for better performance and correctness.",
        "Built scalable Flask APIs for real-time query processing.",
        "Implemented fast inference techniques including flash attention and optimized language modules.",
        "Ensured system scalability, security, and low-latency performance.",
      ],
    },
    {
      company: "TradersHub",
      start: "Oct 2023", end: "Mar 2024",
      summary: "TradersHub is an AI-powered SaaS platform that provides predictive analytics and intelligent trading recommendations. The system leverages machine learning and reinforcement learning models to analyze market trends and optimize trading strategies.",
      tech: ["Python", "Django", "TensorFlow", "Scikit-learn", "XGBoost", "Reinforcement Learning", "AWS (EC2", "S3", "Amplify", "Bedrock)", "Jenkins"],
      bullets: [
        "Built predictive models for real-time market analysis using ML and AI techniques.",
        "Developed intelligent trade recommendation systems based on market patterns.",
        "Applied reinforcement learning to create adaptive trading strategies.",
        "Evaluated AWS Bedrock-hosted LLMs to generate natural-language trade rationale summaries for end users.",
        "Deployed scalable infrastructure on AWS for handling real-time analytics.",
        "Integrated CI/CD pipelines using Jenkins for efficient deployment.",
        "Improved system performance and model accuracy through continuous optimization.",
      ],
    },
    {
      company: "PepsiCo — RAG-based Conversational AI Platform",
      start: "Apr 2023", end: "Sep 2023",
      summary: "Developed an enterprise-level conversational AI platform using RAG architecture to enable natural language interaction with structured CSV datasets. The platform supports intelligent querying, automated workflows, and real-time insights through a multi-agent architecture.",
      tech: ["Python", "FastAPI", "LangChain", "LangGraph", "Azure AI Search", "SQLite", "WebSockets", "QuickChart API", "JWT Authentication"],
      bullets: [
        "Designed and implemented a scalable RAG-based conversational AI system using LangChain and LangGraph agents.",
        "Enabled natural language querying over structured datasets using vector embeddings.",
        "Built multiple AI agents for data validation, segmentation, and automation tasks.",
        "Developed conversational memory for multi-turn interactions.",
        "Implemented JWT-based authentication and secure user workflows.",
        "Integrated QuickChart API for dynamic data visualization.",
        "Used SQLite for storing responses, audit logs, and tracking.",
        "Enabled real-time streaming using WebSockets for better user experience.",
        "Designed modular architecture to support extensibility and scalability.",
      ],
    },
    {
      company: "Veto777 Scraper",
      start: "Aug 2022", end: "Mar 2023",
      summary: "A robust web scraping solution designed to extract real-time sports betting data and trends from multiple platforms. The system ensures high data accuracy and supports analytical decision-making for betting strategies.",
      tech: ["Python", "BeautifulSoup", "Selenium", "Scrapy", "REST APIs", "PostgreSQL", "AWS (Lambda", "EC2", "CloudWatch)"],
      bullets: [
        "Developed and maintained automated scripts for real-time data scraping and ingestion.",
        "Extracted and processed sports odds and betting trends efficiently, feeding a structured PostgreSQL data store.",
        "Analyzed collected data to derive actionable insights.",
        "Scheduled and monitored scraping jobs using AWS CloudWatch, establishing job health and alerting patterns applicable to production data-pipeline monitoring.",
        "Managed data storage and integrity using PostgreSQL.",
        "Ensured system reliability and performance for continuous data extraction.",
      ],
    },
  ],
  education: [
    { degree: "Bachelor of Science", institution: "Chaudhary Charan Singh University" },
  ],
};

function PreviewModal({ row, onClose }: { row: UnifiedRow | null; onClose: () => void }) {
  const open = !!row;
  const isHtml = row?.type === "html";
  const { data, isLoading } = useQuery({
    queryKey: ["render-preview", row?.code],
    queryFn: () => resumeApi.renderPreview({ template_code: row!.code, resume: SAMPLE_RESUME }),
    enabled: open && isHtml,
  });

  return (
    <Modal
      open={open} onCancel={onClose} footer={null}
      // Fill the viewport (with a margin) and stay centred; the resume scrolls
      // inside the iframe rather than pushing the modal below the fold.
      centered width="min(1100px, 94vw)"
      styles={{ body: { padding: 0, height: "calc(100vh - 140px)", overflow: "hidden" } }}
      title={row ? `${row.name} — preview (sample data)` : ""}
      destroyOnHidden
    >
      {!isHtml ? (
        <Alert
          className="m-6"
          type="info" showIcon
          message="DOCX templates can't be previewed inline."
          description="Run the analyser with this template to render a sample. Or click the row to edit the template's metadata."
        />
      ) : isLoading ? (
        <div className="py-12 text-center text-ink-2">Rendering preview…</div>
      ) : (
        <iframe
          title="Template preview"
          srcDoc={data?.html ?? ""}
          sandbox=""
          className="block w-full h-full bg-surface rounded-b-lg border-t border-line"
        />
      )}
    </Modal>
  );
}
