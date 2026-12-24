import {createSite, deleteSite, publishAndWaitJobEnding} from '@jahia/cypress';

/**
 * The jContent UI of the module: the header action of the Page Builder view and the jobs dialog it
 * opens (a moonstone Modal since the Vite migration, formerly a Material-UI Dialog).
 */
describe('Page Builder Background Jobs — dialog', () => {
    const SITE_KEY = 'pbjuisite';
    const ACTION = '[data-sel-role="pageBuilderBackgroundJobs"]';
    const DIALOG = '[role="dialog"][aria-labelledby="background-jobs-dialog-title"]';

    const openDialog = () => {
        // Pages open in the Page Builder view, where the action is shown
        cy.visit(`/jahia/jcontent/${SITE_KEY}/en/pages/home`);
        // The action is shown once jContent has loaded the page. The first render of a page of the site on
        // a fresh Jahia is slow: measured 22 s in the Docker harness, then less than 1.5 s for the next
        // renders, so the default 4 s is too short for the first visit.
        cy.get(ACTION, {timeout: 60000}).should('be.visible').and('contain.text', 'Publication jobs');
        // The jContent view stays under a loading mask (z-index 9999, above the modal) until the page is
        // rendered in the Page Builder iframe: the first render on a fresh Jahia takes several seconds
        cy.get('[style*="color-light40"]', {timeout: 30000}).should('not.exist');
        cy.get(ACTION).click();
        cy.get(DIALOG).should('be.visible');
    };

    before(() => {
        cy.login();
        createSite(SITE_KEY, {
            languages: 'en',
            locale: 'en',
            serverName: 'localhost',
            templateSet: 'dx-base-demo-templates'
        });
        // A finished publication of the site, for the dialog to list
        publishAndWaitJobEnding(`/sites/${SITE_KEY}/home`, ['en']);
    });

    beforeEach(() => {
        cy.login();
    });

    after(() => {
        cy.login();
        deleteSite(SITE_KEY);
    });

    it('opens the publication jobs dialog from the Page Builder header', () => {
        openDialog();
        cy.get(DIALOG).find('#background-jobs-dialog-title').should('have.text', 'PUBLICATION JOBS');
        cy.get(DIALOG).contains('Auto refresh').should('be.visible');
        cy.get(DIALOG).contains('button', 'Refresh').should('be.visible');
        // The publication of the site made in before() is listed, triggered by root
        cy.get(DIALOG).find('table th').should('contain.text', 'Job name');
        cy.get(DIALOG).find('table tbody tr').filter(':contains("PublicationJob")').should('have.length.greaterThan', 0)
            .first().should('contain.text', 'root');
    });

    it('closes with the Close button', () => {
        openDialog();
        cy.get(DIALOG).find('footer').contains('button', 'Close').click();
        cy.get(DIALOG).should('not.exist');
    });

    it('closes with Escape', () => {
        openDialog();
        cy.get('body').type('{esc}');
        cy.get(DIALOG).should('not.exist');
    });

    it('opens again after it was closed', () => {
        openDialog();
        cy.get(DIALOG).find('footer').contains('button', 'Close').click();
        cy.get(DIALOG).should('not.exist');
        cy.get(ACTION).click();
        cy.get(DIALOG).should('be.visible');
    });
});
