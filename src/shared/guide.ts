export interface GuideDocumentSummary {
  name: string;
  title: string;
  updated_at: string;
  size: number;
}

export interface GuideDocument extends GuideDocumentSummary {
  content: string;
}
