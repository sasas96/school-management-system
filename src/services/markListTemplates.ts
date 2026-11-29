
import { supabase } from '@/supabase';

const TABLE = 'mark_list_templates';
const BUCKET = 'mark-list-templates';

export interface MarkListTemplate {
  id: string;
  user_id: string;
  name: string;
  storage_path: string;
  template_config: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

async function getCurrentUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();

  if (error) throw error;
  if (!data.user) {
    throw new Error('You must be signed in to manage templates.');
  }

  return data.user.id;
}

// Get all templates belonging to the signed-in teacher.
export async function getMarkListTemplates(): Promise<MarkListTemplate[]> {
  const userId = await getCurrentUserId();

  const { data, error } = await supabase
    .from(TABLE)
    .select('*')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });

  if (error) throw error;

  return (data ?? []) as MarkListTemplate[];
}

// Upload the original document and save its template record.
export async function createMarkListTemplate(
  name: string,
  file: File,
  config: Record<string, unknown> = {}
): Promise<MarkListTemplate> {
  const userId = await getCurrentUserId();

  if (!name.trim()) {
    throw new Error('Template name is required.');
  }

  if (!file || file.size === 0) {
    throw new Error('Please select a valid file.');
  }

  const allowedTypes = [
    'application/pdf',
    'image/png',
    'image/jpeg',
  ];

  if (!allowedTypes.includes(file.type)) {
    throw new Error('Only PDF, PNG and JPG files are supported.');
  }

  const templateId = crypto.randomUUID();
  const extension = file.name.split('.').pop()?.toLowerCase() || 'pdf';
  const storagePath = `${userId}/${templateId}/original.${extension}`;

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(storagePath, file, {
      upsert: false,
      contentType: file.type,
    });

  if (uploadError) throw uploadError;

  const { data, error: insertError } = await supabase
    .from(TABLE)
    .insert({
      id: templateId,
      user_id: userId,
      name: name.trim(),
      storage_path: storagePath,
      template_config: config,
    })
    .select('*')
    .single();

  if (insertError) {
    // Avoid leaving an uploaded file without a database record.
    await supabase.storage
      .from(BUCKET)
      .remove([storagePath]);

    throw insertError;
  }

  return data as MarkListTemplate;
}

// Get a temporary URL for previewing/downloading a private template.
export async function getTemplateFileUrl(
  storagePath: string
): Promise<string> {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, 60 * 10);

  if (error) throw error;

  return data.signedUrl;
}

// Rename a template.
export async function renameMarkListTemplate(
  templateId: string,
  newName: string
): Promise<void> {
  const userId = await getCurrentUserId();

  if (!newName.trim()) {
    throw new Error('Template name is required.');
  }

  const { error } = await supabase
    .from(TABLE)
    .update({
      name: newName.trim(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', templateId)
    .eq('user_id', userId);

  if (error) throw error;
}

// Delete a template and its stored file.
export async function deleteMarkListTemplate(
  template: MarkListTemplate
): Promise<void> {
  const userId = await getCurrentUserId();

  if (template.user_id !== userId) {
    throw new Error('You cannot delete another teacher’s template.');
  }

  const { error: storageError } = await supabase.storage
    .from(BUCKET)
    .remove([template.storage_path]);

  if (storageError) throw storageError;

  const { error: databaseError } = await supabase
    .from(TABLE)
    .delete()
    .eq('id', template.id)
    .eq('user_id', userId);

  if (databaseError) throw databaseError;
}
