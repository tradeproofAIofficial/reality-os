export type AssetType =
  | "property"
  | "vehicle"
  | "object"
  | "equipment"
  | "location"
  | "inventory"
  | "other";

export type CaptureMethod = "camera" | "video" | "upload" | "import";

export type RealityAsset = {
  id: string;
  owner_id: string;
  name: string;
  asset_type: AssetType;
  description: string | null;
  created_at: string;
};

export type RealityObservation = {
  id: string;
  asset_id: string;
  owner_id: string;
  notes: string | null;
  capture_method: CaptureMethod;
  server_received_at: string;
};

export type EvidenceFile = {
  id: string;
  observation_id: string;
  asset_id: string;
  storage_path: string;
  original_filename: string;
  mime_type: string;
  byte_size: number;
  sha256_hex: string;
  created_at: string;
};
