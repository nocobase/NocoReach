import { NavigationGuardProvider } from '@nocobase/app-client';
import { I18nRuntime } from '@nocobase/i18n';
import { I18nProvider } from '@nocobase/i18n/client';
import { render } from '@testing-library/react';
import {
  createMemoryRouter,
  Route,
  RouterProvider,
  Routes,
} from 'react-router';
import locales from '../../client/locales';
import ProjectKnowledgePage from '../../client/pages/project-knowledge/index';
import KnowledgeAddDialog from '../../client/pages/project-knowledge/knowledge-add';
import KnowledgeTab from '../../client/pages/project-knowledge/knowledge-base';
import KnowledgeItemDrawer from '../../client/pages/project-knowledge/knowledge-item';
import MemoryTab from '../../client/pages/project-knowledge/memory';
import MemoryEditDialog from '../../client/pages/project-knowledge/memory-edit';
import MemoryGenerateDialog from '../../client/pages/project-knowledge/memory-generate';

// The 项目知识 routes as client/nocoreach-routes.ts declares them, without the lazy loading and the page gates.
export async function mountProjectKnowledge(path = '/project') {
  const runtime = new I18nRuntime({
    defaultLocale: 'zh-CN',
    locales: ['zh-CN', 'en-US'],
    applicationNamespace: 'nocoreach',
  });
  runtime.registerApplicationNamespace('nocoreach', locales);
  await runtime.init();
  // The application renders its routes under a guard boundary inside a plain router, so leave guards hold the page,
  // including on Back; a splat route keeps the memory router's state and navigate for the tests.
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <NavigationGuardProvider>
            <Routes>
              <Route path='/project' Component={ProjectKnowledgePage}>
                <Route path='memory' Component={MemoryTab}>
                  <Route path='edit' Component={MemoryEditDialog} />
                  <Route path='generate' Component={MemoryGenerateDialog} />
                </Route>
                <Route path='knowledge' Component={KnowledgeTab}>
                  <Route path='new' Component={KnowledgeAddDialog} />
                  <Route path=':itemId' Component={KnowledgeItemDrawer} />
                </Route>
              </Route>
            </Routes>
          </NavigationGuardProvider>
        ),
      },
    ],
    { initialEntries: [path] },
  );
  render(
    <I18nProvider runtime={runtime}>
      <RouterProvider router={router} />
    </I18nProvider>,
  );
  return router;
}
