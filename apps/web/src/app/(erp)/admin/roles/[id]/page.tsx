'use client';

import { useParams } from 'next/navigation';
import { RoleEditor } from '@/components/admin/role-editor';

export default function EditRolePage() {
  const { id } = useParams<{ id: string }>();
  return <RoleEditor key={id} roleId={id} />;
}
