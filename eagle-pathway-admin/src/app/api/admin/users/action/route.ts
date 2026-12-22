import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';

export async function POST(req: NextRequest) {
  try {
    const authResult = await verifyAdminRequest(req);
    if (!authResult.authorized) {
      return authResult.errorResponse!;
    }

    const body = await req.json();
    const { action, userId, newPassword, title, message } = body;

    const supabaseAdmin = getStrictAdminClient();
    const USER_LIST_COLUMNS = 'id, full_name, email, phone, role, roles, active_role, city, created_at';

    const fetchAllAuthUsers = async () => {
      const all: any[] = [];
      let page = 1;
      const perPage = 1000;
      while (true) {
        const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
        if (error) {
          console.error('Error listing auth users page', page, error);
          break;
        }
        if (!data?.users || data.users.length === 0) break;
        all.push(...data.users);
        if (data.users.length < perPage) break;
        page++;
      }
      return all;
    };

    const hydrateAuthUserRow = (u: any, authUser: any) => {
      const isBanned = !!(authUser?.banned_until && new Date(authUser.banned_until) > new Date());
      const isDeleted = !!(authUser?.user_metadata?.is_deleted || u.role === 'archived');
      const deletedAt = authUser?.user_metadata?.deleted_at || null;

      return {
        ...u,
        is_suspended: isBanned && !isDeleted,
        is_deleted: isDeleted,
        deleted_at: deletedAt,
        previous_role: authUser?.user_metadata?.previous_role || u.role || 'student',
        last_sign_in_at: authUser?.last_sign_in_at || null,
      };
    };

    // 0A. PAGINATED USERS QUERY (reduces DB payload/memory by ~95%)
    if (action === 'get_users_page') {
      try {
        const safePage = Math.max(1, Number(body.page) || 1);
        const safePageSize = Math.min(100, Math.max(1, Number(body.pageSize) || 15));
        const cleanSearch = String(body.search || '').replace(/[%(),]/g, ' ').trim();
        const roleFilter = String(body.roleFilter || 'all');
        const cityFilter = String(body.cityFilter || 'all');
        const statusFilter = String(body.statusFilter || 'all');

        const allowedRoles = new Set(['student', 'parent', 'tutor', 'company', 'admin']);
        const validRoleFilter = allowedRoles.has(roleFilter) ? roleFilter : 'all';

        const [
          authUsers,
          totalUsersRes,
          studentsCountRes,
          tutorsCountRes,
          citiesRes,
        ] = await Promise.all([
          fetchAllAuthUsers(),
          supabaseAdmin
            .from('users')
            .select('id', { count: 'exact', head: true })
            .or('is_archived.is.null,is_archived.eq.false'),
          supabaseAdmin
            .from('users')
            .select('id', { count: 'exact', head: true })
            .or('is_archived.is.null,is_archived.eq.false')
            .eq('role', 'student'),
          supabaseAdmin
            .from('users')
            .select('id', { count: 'exact', head: true })
            .or('is_archived.is.null,is_archived.eq.false')
            .eq('role', 'tutor'),
          supabaseAdmin
            .from('users')
            .select('city')
            .not('city', 'is', null)
            .limit(1000),
        ]);

        const authUserMap = new Map<string, any>();
        const suspendedIds: string[] = [];
        const deletedAuthIds: string[] = [];

        for (const au of authUsers) {
          authUserMap.set(au.id, au);
          const isDeleted = Boolean(au?.user_metadata?.is_deleted);
          const isBanned = Boolean(au?.banned_until && new Date(au.banned_until) > new Date());
          if (isDeleted) deletedAuthIds.push(au.id);
          else if (isBanned) suspendedIds.push(au.id);
        }

        const citySet = new Set<string>();
        for (const row of citiesRes.data || []) {
          if (row.city) citySet.add(row.city);
        }

        const cities = Array.from(citySet).sort();
        const summary = {
          totalUsersCount: Math.max(0, (totalUsersRes.count ?? 0) - deletedAuthIds.length),
          totalStudentsCount: studentsCountRes.count ?? 0,
          totalTutorsCount: tutorsCountRes.count ?? 0,
          totalSuspendedCount: suspendedIds.length,
        };

        if (statusFilter === 'suspended' && suspendedIds.length === 0) {
          return NextResponse.json({
            users: [],
            totalCount: 0,
            page: safePage,
            pageSize: safePageSize,
            cities,
            summary,
          });
        }

        let query = supabaseAdmin
          .from('users')
          .select(USER_LIST_COLUMNS, { count: 'exact' });

        if (cleanSearch) {
          query = query.or(
            `full_name.ilike.%${cleanSearch}%,email.ilike.%${cleanSearch}%,phone.ilike.%${cleanSearch}%`
          );
        }
        if (validRoleFilter !== 'all') {
          query = query.or(
            `role.eq.${validRoleFilter},active_role.eq.${validRoleFilter},roles.cs.{${validRoleFilter}}`
          );
        }
        if (cityFilter !== 'all') {
          query = query.eq('city', cityFilter);
        }

        if (statusFilter === 'deleted') {
          if (deletedAuthIds.length > 0 && deletedAuthIds.length <= 200) {
            query = query.or(`is_archived.eq.true,active_role.eq.archived,id.in.(${deletedAuthIds.join(',')})`);
          } else {
            query = query.or('is_archived.eq.true,active_role.eq.archived');
          }
        } else if (statusFilter === 'suspended') {
          query = query
            .in('id', suspendedIds.slice(0, 200))
            .or('is_archived.is.null,is_archived.eq.false');
        } else if (statusFilter === 'active') {
          query = query.or('is_archived.is.null,is_archived.eq.false');
          const excludeIds = [...deletedAuthIds, ...suspendedIds].slice(0, 200);
          if (excludeIds.length > 0) {
            query = query.not('id', 'in', `(${excludeIds.join(',')})`);
          }
        } else {
          query = query.or('is_archived.is.null,is_archived.eq.false');
          if (deletedAuthIds.length > 0 && deletedAuthIds.length <= 200) {
            query = query.not('id', 'in', `(${deletedAuthIds.join(',')})`);
          }
        }

        const from = (safePage - 1) * safePageSize;
        const to = from + safePageSize - 1;
        const { data: pageRows, count, error } = await query
          .order('created_at', { ascending: false })
          .range(from, to);

        if (error) throw error;

        const hydrated = (pageRows || []).map((u: any) => hydrateAuthUserRow(u, authUserMap.get(u.id)));
        return NextResponse.json({
          users: hydrated,
          totalCount: count ?? hydrated.length,
          page: safePage,
          pageSize: safePageSize,
          cities,
          summary,
        });
      } catch (err: any) {
        console.error('Error fetching paginated users in admin action:', err);
        return NextResponse.json({ error: err.message || 'Failed to fetch users' }, { status: 500 });
      }
    }

    // 0B. GET ALL USERS WITH LIVE SUSPENSION & ARCHIVED STATUS (kept for backwards compatibility)
    if (action === 'get_all_users') {
      const fetchAllDbUsers = async () => {
        const all: any[] = [];
        let from = 0;
        const batchSize = 1000;
        while (true) {
          const { data, error } = await supabaseAdmin
            .from('users')
            .select(USER_LIST_COLUMNS)
            .order('created_at', { ascending: false })
            .range(from, from + batchSize - 1);
          if (error) throw error;
          if (!data || data.length === 0) break;
          all.push(...data);
          if (data.length < batchSize) break;
          from += batchSize;
        }
        return all;
      };

      try {
        const [dbUsers, authUsers] = await Promise.all([
          fetchAllDbUsers(),
          fetchAllAuthUsers(),
        ]);

        // Deduplicate database users by ID to guard against concurrent signup pagination shifts
        const uniqueDbUsers = Array.from(new Map(dbUsers.map((u: any) => [u.id, u])).values());

        // Map auth metadata (banned status, is_deleted, previous_role)
        const authUserMap = new Map<string, any>();
        for (const u of authUsers) {
          authUserMap.set(u.id, u);
        }

        const usersWithStatus = uniqueDbUsers.map((u: any) => hydrateAuthUserRow(u, authUserMap.get(u.id)));

        return NextResponse.json({ users: usersWithStatus });
      } catch (err: any) {
        console.error('Error fetching all users in admin action:', err);
        return NextResponse.json({ error: err.message || 'Failed to fetch users' }, { status: 500 });
      }
    }

    if (!userId) {
      return NextResponse.json({ error: 'Missing userId parameter' }, { status: 400 });
    }

    // 1. GET FULL DETAILS
    if (action === 'get_details') {
      const [{ data: dbUser, error: dbErr }, { data: authUser, error: authErr }] = await Promise.all([
        supabaseAdmin.from('users').select('*').eq('id', userId).single(),
        supabaseAdmin.auth.admin.getUserById(userId),
      ]);

      if (dbErr && !dbUser) {
        return NextResponse.json({ error: dbErr.message || 'User not found' }, { status: 404 });
      }

      // Fetch user activity counts and documents
      const [
        { count: appsCount },
        { count: bookingsCount },
        { count: sopsCount },
        { data: rawDocuments },
      ] = await Promise.all([
        supabaseAdmin.from('applications').select('id', { count: 'exact', head: true }).eq('user_id', userId),
        supabaseAdmin.from('bookings').select('id', { count: 'exact', head: true }).eq('student_id', userId),
        supabaseAdmin.from('sop_reviews').select('id', { count: 'exact', head: true }).eq('user_id', userId),
        supabaseAdmin
          .from('documents')
          .select('id, user_id, application_id, document_type, file_name, file_url, file_size, status, reviewer_notes, uploaded_at, file_path, cloud_url, text_content')
          .eq('user_id', userId)
          .order('uploaded_at', { ascending: false })
          .limit(100),
      ]);

      // Batch sign document URLs in 1 storage call instead of N sequential calls
      const docsList = rawDocuments || [];
      const pathsToSign = docsList
        .map((doc: any, idx: number) => ({
          idx,
          path: doc.file_path || (!doc.file_url?.startsWith('http') ? doc.file_url : null),
        }))
        .filter((item): item is { idx: number; path: string } => Boolean(item.path));

      let signedDocs = docsList;
      if (pathsToSign.length > 0) {
        const { data: batchSigned } = await supabaseAdmin.storage
          .from('documents')
          .createSignedUrls(
            pathsToSign.map((p) => p.path),
            60 * 60 * 24 * 7
          );
        const signedMap = new Map<number, { signedUrl: string; path: string }>();
        if (Array.isArray(batchSigned)) {
          batchSigned.forEach((row, i) => {
            const target = pathsToSign[i];
            if (target && row?.signedUrl) {
              signedMap.set(target.idx, { signedUrl: row.signedUrl, path: target.path });
            }
          });
        }
        signedDocs = docsList.map((doc: any, idx: number) => {
          const hit = signedMap.get(idx);
          return hit ? { ...doc, file_url: hit.signedUrl, file_path: hit.path } : doc;
        });
      }

      const isBanned = !!(authUser?.user?.banned_until && new Date(authUser.user.banned_until) > new Date());
      const isDeleted = !!(authUser?.user?.user_metadata?.is_deleted || dbUser.role === 'archived');

      return NextResponse.json({
        user: {
          ...dbUser,
          is_suspended: isBanned && !isDeleted,
          is_deleted: isDeleted,
          deleted_at: authUser?.user?.user_metadata?.deleted_at || null,
          previous_role: authUser?.user?.user_metadata?.previous_role || dbUser.role || 'student',
          last_sign_in_at: authUser?.user?.last_sign_in_at || null,
          email_confirmed_at: authUser?.user?.email_confirmed_at || null,
        },
        stats: {
          applications: appsCount || 0,
          bookings: bookingsCount || 0,
          sop_reviews: sopsCount || 0,
        },
        documents: signedDocs,
      });
    }

    // 2. SUSPEND USER (100-year ban duration + sync public.users.is_suspended for RLS)
    if (action === 'suspend') {
      const { data, error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        ban_duration: '876000h',
      });
      if (error) {
        return NextResponse.json({ error: error.message || 'Failed to suspend user' }, { status: 500 });
      }
      await supabaseAdmin.from('users').update({ is_suspended: true }).eq('id', userId);
      return NextResponse.json({ success: true, message: 'User account has been suspended.', user: data.user });
    }

    // 3. UNSUSPEND USER (Remove ban duration + clear public.users.is_suspended)
    if (action === 'unsuspend') {
      const { data, error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        ban_duration: 'none',
      });
      if (error) {
        return NextResponse.json({ error: error.message || 'Failed to reactivate user' }, { status: 500 });
      }
      await supabaseAdmin.from('users').update({ is_suspended: false }).eq('id', userId);
      return NextResponse.json({ success: true, message: 'User account has been reactivated.', user: data.user });
    }

    // 4. SOFT DELETE / ARCHIVE USER
    if (action === 'delete') {
      const { data: currentDbUser } = await supabaseAdmin.from('users').select('role').eq('id', userId).single();
      const currentRole = currentDbUser?.role || 'student';

      // 1. Update Auth user metadata & ban user
      const { error: authErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        ban_duration: '876000h',
        user_metadata: { is_deleted: true, deleted_at: new Date().toISOString(), previous_role: currentRole },
      });
      if (authErr) {
        console.warn('Auth soft delete warning:', authErr);
      }

      // 2. Update DB user role to 'archived'
      await supabaseAdmin.from('users').update({ role: 'archived', active_role: 'archived' }).eq('id', userId);

      return NextResponse.json({ success: true, message: 'User account has been archived.' });
    }

    // 5. RESTORE ARCHIVED USER
    if (action === 'restore') {
      const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(userId);
      const previousRole = authUser?.user?.user_metadata?.previous_role || 'student';

      // 1. Unban & update metadata in Auth
      const { error: authErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        ban_duration: 'none',
        user_metadata: { is_deleted: false, deleted_at: null },
      });
      if (authErr) {
        return NextResponse.json({ error: authErr.message }, { status: 500 });
      }

      // 2. Restore DB user role via RPC
      await supabaseAdmin.rpc('admin_set_user_role', { p_user_id: userId, p_role: previousRole });

      return NextResponse.json({ success: true, message: `User account restored to ${previousRole}.` });
    }

    // 6. PERMANENT PURGE (HARD DELETE)
    if (action === 'purge') {
      // Check for active bookings before purging to prevent orphaned financial history
      const { data: tutorRow } = await supabaseAdmin.from('tutors').select('id').eq('user_id', userId).maybeSingle();
      if (tutorRow?.id) {
        const { count: bookingCount } = await supabaseAdmin
          .from('bookings')
          .select('id', { count: 'exact', head: true })
          .eq('tutor_id', tutorRow.id);
        if (bookingCount && bookingCount > 0) {
          return NextResponse.json(
            { error: 'Cannot permanently delete this tutor because they have existing bookings. Suspend or revoke instead.' },
            { status: 400 }
          );
        }
        await supabaseAdmin.from('tutors').delete().eq('id', tutorRow.id);
      }

      await supabaseAdmin.from('tutor_applications').delete().eq('tutor_id', userId);
      await supabaseAdmin.from('notifications').delete().eq('user_id', userId);

      const { error: authErr } = await supabaseAdmin.auth.admin.deleteUser(userId);
      if (authErr) console.warn('Auth purge warning:', authErr);
      const { error: dbErr } = await supabaseAdmin.from('users').delete().eq('id', userId);
      if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
      return NextResponse.json({ success: true, message: 'User account permanently purged.' });
    }

    // 7. RESET PASSWORD
    if (action === 'reset_password') {
      if (newPassword) {
        const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password: newPassword });
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        return NextResponse.json({ success: true, message: 'Password updated successfully.' });
      } else {
        const { data: userProfile } = await supabaseAdmin.from('users').select('email').eq('id', userId).single();
        if (!userProfile?.email) return NextResponse.json({ error: 'User email not found' }, { status: 400 });
        
        const { data: linkData, error } = await supabaseAdmin.auth.admin.generateLink({
          type: 'recovery',
          email: userProfile.email,
        });
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        return NextResponse.json({
          success: true,
          message: 'Password reset link generated.',
          action_link: linkData.properties?.action_link,
        });
      }
    }

    // 8. SEND DIRECT NOTIFICATION
    if (action === 'send_notification') {
      if (!title || !message) {
        return NextResponse.json({ error: 'Title and message are required' }, { status: 400 });
      }
      const { error } = await supabaseAdmin.from('notifications').insert({
        user_id: userId,
        title,
        body: message,
        type: 'application_update',
        is_read: false,
        created_at: new Date().toISOString(),
      });
      if (error) {
        console.error('Notification insert error:', error);
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ success: true, message: 'Notification sent to user.' });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (err: any) {
    console.error('Error in /api/admin/users/action:', err);
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
